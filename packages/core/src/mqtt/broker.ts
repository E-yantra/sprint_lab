/**
 * A small MQTT broker in the page, with mosquitto's behaviour for what the
 * PacBot theme uses: clients with ids (a second client with the same id
 * takes over), subscriptions with + and # wildcards, one retained message
 * per topic, and delivery in publish order. Nothing can be lost in memory,
 * so every QoS is delivered reliably; the QoS is still recorded and
 * reported. Page components, Python (through PythonHost) and the terminal
 * share one broker.
 */
import { filterError, topicError, topicMatches } from './topics';

export type QoS = 0 | 1 | 2;
export interface BrokerMessage { topic: string; payload: Uint8Array; qos: QoS; retain: boolean }
export interface PublishOptions { qos?: QoS; retain?: boolean }

export class MqttError extends Error {
  override name = 'MqttError';
}

export interface BrokerClient {
  readonly id: string;
  readonly connected: boolean;
  subscribe(filter: string, qos?: QoS): void;
  unsubscribe(filter: string): void;
  publish(topic: string, payload: string | Uint8Array, opts?: PublishOptions): void;
  onMessage(cb: (message: BrokerMessage) => void): () => void;
  /** Called when the broker drops this client (a takeover or a reset), not after its own disconnect(). */
  onDisconnect(cb: (reason: string) => void): () => void;
  disconnect(): void;
}

interface ClientState {
  id: string;
  subs: Map<string, QoS>;
  onMessage: Set<(message: BrokerMessage) => void>;
  onDisconnect: Set<(reason: string) => void>;
  delivered: number;
}

/** Topics remembered for listing and Tab completion (a program may invent a new topic per message). */
const SEEN_LIMIT = 1000;
const encoder = new TextEncoder();
const bytes = (payload: string | Uint8Array) => (typeof payload === 'string' ? encoder.encode(payload) : payload);

export class MqttBroker {
  onError: (err: unknown) => void = (err) => console.error(err);
  private readonly clients = new Map<string, ClientState>();
  private readonly retained = new Map<string, BrokerMessage>();
  private readonly seen = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly queue: Array<() => void> = [];
  private delivering = false;
  private nextAuto = 1;

  connect(clientId = ''): BrokerClient {
    // The `connected` getter below needs the broker (an object-literal getter has its own `this`).
    const broker = this;
    const id = clientId || `auto-${this.nextAuto++}`;
    const old = this.clients.get(id);
    if (old) this.drop(old, 'another client connected with the same id');
    const state: ClientState = { id, subs: new Map(), onMessage: new Set(), onDisconnect: new Set(), delivered: 0 };
    this.clients.set(id, state);
    const live = () => {
      if (this.clients.get(id) !== state) throw new MqttError(`MQTT client "${id}" is not connected`);
    };
    return {
      id,
      get connected() {
        return broker.clients.get(id) === state;
      },
      subscribe: (filter, qos = 0) => {
        live();
        const problem = filterError(filter);
        if (problem) throw new MqttError(`Invalid subscription filter "${filter}": ${problem}`);
        state.subs.set(filter, qos);
        for (const m of this.retained.values()) {
          if (topicMatches(filter, m.topic)) {
            this.enqueue(() => this.deliver(state, { ...m, qos: Math.min(m.qos, qos) as QoS, retain: true }));
          }
        }
        this.run();
      },
      unsubscribe: (filter) => {
        state.subs.delete(filter);
      },
      publish: (topic, payload, opts = {}) => {
        live();
        this.publish(topic, bytes(payload), opts.qos ?? 0, opts.retain ?? false);
      },
      onMessage: (cb) => {
        state.onMessage.add(cb);
        return () => state.onMessage.delete(cb);
      },
      onDisconnect: (cb) => {
        state.onDisconnect.add(cb);
        return () => state.onDisconnect.delete(cb);
      },
      disconnect: () => {
        if (this.clients.get(id) === state) this.clients.delete(id);
      },
    };
  }

  topics(): string[] {
    return [...new Set([...this.seen, ...this.retained.keys()])].sort();
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  stats(): Array<{ id: string; subscriptions: string[]; delivered: number }> {
    return [...this.clients.values()].map((c) => ({ id: c.id, subscriptions: [...c.subs.keys()], delivered: c.delivered }));
  }

  /** Forget retained messages and topics and disconnect every client (an exercise ended or reset). */
  reset(reason = 'the broker was reset'): void {
    for (const c of [...this.clients.values()]) this.drop(c, reason);
    this.retained.clear();
    this.seen.clear();
    this.changed();
  }

  private publish(topic: string, payload: Uint8Array, qos: QoS, retain: boolean): void {
    const problem = topicError(topic);
    if (problem) throw new MqttError(`Invalid topic "${topic}": ${problem}`);
    if (retain) {
      if (payload.length === 0) this.retained.delete(topic);
      else this.retained.set(topic, { topic, payload, qos, retain: true });
    }
    if (!this.seen.has(topic)) {
      this.seen.add(topic);
      if (this.seen.size > SEEN_LIMIT) this.seen.delete(this.seen.values().next().value!);
      this.changed();
    }
    for (const c of this.clients.values()) {
      let best = -1;
      for (const [filter, q] of c.subs) if (topicMatches(filter, topic)) best = Math.max(best, q);
      if (best >= 0) {
        const message: BrokerMessage = { topic, payload, qos: Math.min(best, qos) as QoS, retain: false };
        this.enqueue(() => this.deliver(c, message));
      }
    }
    this.run();
  }

  private deliver(c: ClientState, message: BrokerMessage): void {
    if (this.clients.get(c.id) !== c) return;
    c.delivered += 1;
    for (const cb of c.onMessage) {
      try {
        cb(message);
      } catch (err) {
        this.onError(err);
      }
    }
  }

  private drop(c: ClientState, reason: string): void {
    if (this.clients.get(c.id) !== c) return;
    this.clients.delete(c.id);
    for (const cb of c.onDisconnect) {
      try {
        cb(reason);
      } catch (err) {
        this.onError(err);
      }
    }
  }

  /** Deliveries run one after another, so a handler that publishes cannot reorder or nest deliveries. */
  private enqueue(job: () => void): void {
    this.queue.push(job);
  }

  private run(): void {
    if (this.delivering) return;
    this.delivering = true;
    try {
      while (this.queue.length > 0) this.queue.shift()!();
    } finally {
      this.delivering = false;
    }
  }

  private changed(): void {
    for (const cb of this.listeners) cb();
  }
}
