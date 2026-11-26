/**
 * The page side of the Python bridge: carries out the worker's requests on
 * the ROS graph, and sends Python the graph's traffic for it (messages,
 * service requests, responses) through the inbox. Python nodes are graph
 * members like the simulated controllers, so the ros2 terminal sees them.
 * The host knows no rclpy semantics: executors, futures, goal handles and
 * parameters all live in Python.
 */
import { type Graph, type GraphNode, type Message, type Publisher, type QoS, type ServiceClient } from '../ros/graph';
import type { BrokerClient, MqttBroker, QoS as MqttQoS } from '../mqtt/broker';
import { resolveName } from '../ros/names';

export const PYTHON_OWNER = 'python';
export const ENDED = 'The Python program ended before answering';

export type BridgeOp =
  | { op: 'call'; id: number; fn: string; args: Record<string, unknown> }
  | { op: 'publish'; pub: number; data: Message }
  | { op: 'request'; cli: number; call: number; data: Message }
  | { op: 'respond'; call: number; data?: Message; error?: string }
  | { op: 'log'; node: number; level: number; name: string; text: string }
  | { op: 'note'; text: string }
  | { op: 'mqtt_connect'; client: number; client_id: string }
  | { op: 'mqtt_disconnect'; client: number }
  | { op: 'mqtt_sub'; client: number; filter: string; qos: MqttQoS }
  | { op: 'mqtt_unsub'; client: number; filter: string }
  | { op: 'mqtt_pub'; client: number; topic: string; text?: string; b64?: string; qos: MqttQoS; retain: boolean };

export type InboxEvent =
  | { t: 'reply'; id: number; ok: true; value: unknown }
  | { t: 'reply'; id: number; ok: false; error: { type: string; message: string } }
  | { t: 'msg'; sub: number; data: Message }
  | { t: 'req'; srv: number; call: number; data: Message }
  | { t: 'res'; call: number; ok: true; data: Message }
  | { t: 'res'; call: number; ok: false; error: string }
  | { t: 'mqtt'; client: number; topic: string; text?: string; b64?: string; qos: number; retain: boolean }
  | { t: 'mqtt_gone'; client: number; reason: string };

interface Endpoint { destroy(): void }
interface Entry { node: number; end: Endpoint }

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const utf8 = new TextDecoder('utf-8', { fatal: true });

/** A payload for the inbox: text when it is valid UTF-8, otherwise base64. */
function encodePayload(payload: Uint8Array): { text: string } | { b64: string } {
  try {
    return { text: utf8.decode(payload) };
  } catch {
    let binary = '';
    for (const b of payload) binary += String.fromCharCode(b);
    return { b64: btoa(binary) };
  }
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

export class PythonHost {
  private readonly nodes = new Map<number, GraphNode>();
  private readonly ends = new Map<number, Entry>();
  private readonly waiting = new Map<number, { resolve(m: Message): void; reject(e: Error): void }>();
  private nextId = 1;
  private readonly mqttClients = new Map<number, BrokerClient>();
  /** Clients the broker dropped this run: what Python sends for them before it reads mqtt_gone is lost, as on a network. */
  private readonly droppedMqtt = new Set<number>();
  /** Bumped by endRun(): answers that arrive later belong to an ended run. */
  private run = 0;

  constructor(
    private readonly graph: Graph,
    private readonly send: (event: InboxEvent) => void,
    private readonly onError: (text: string) => void,
    private readonly broker: MqttBroker | null = null,
    private readonly onNote: (text: string) => void = () => undefined,
  ) {}

  handle(op: BridgeOp): void {
    switch (op.op) {
      case 'call': this.reply(op.id, () => this.call(op.fn, op.args ?? {})); break;
      case 'publish': this.publish(op.pub, op.data); break;
      case 'request': this.request(op.cli, op.call, op.data); break;
      case 'respond': this.respond(op.call, op.data, op.error); break;
      case 'log': {
        const node = this.nodes.get(op.node);
        if (node) this.graph.log(node, op.level, op.text, op.name);
        break;
      }
      case 'note': this.onNote(op.text); break;
      case 'mqtt_connect': this.mqttConnect(op.client, op.client_id); break;
      case 'mqtt_disconnect': {
        this.mqttClients.get(op.client)?.disconnect();
        this.mqttClients.delete(op.client);
        break;
      }
      case 'mqtt_sub': this.withMqtt(op.client, (c) => c.subscribe(op.filter, op.qos)); break;
      case 'mqtt_unsub': this.withMqtt(op.client, (c) => c.unsubscribe(op.filter)); break;
      case 'mqtt_pub':
        this.withMqtt(op.client, (c) => c.publish(op.topic, op.b64 !== undefined ? fromBase64(op.b64) : op.text ?? '',
          { qos: op.qos, retain: op.retain }));
        break;
      default: this.onError(`Unknown bridge operation: ${JSON.stringify(op)}`);
    }
  }

  /** The program ended: remove its nodes and fail the service calls it never answered. */
  endRun(): void {
    this.run += 1;
    for (const c of this.mqttClients.values()) c.disconnect();
    this.mqttClients.clear();
    this.droppedMqtt.clear();
    this.graph.removeOwner(PYTHON_OWNER);
    this.nodes.clear();
    this.ends.clear();
    for (const w of this.waiting.values()) w.reject(new Error(ENDED));
    this.waiting.clear();
  }

  private mqttConnect(client: number, clientId: string): void {
    if (!this.broker) {
      this.onError('MQTT is not available on this page');
      return;
    }
    const c = this.broker.connect(clientId);
    this.mqttClients.set(client, c);
    c.onMessage((m) => this.send({ t: 'mqtt', client, topic: m.topic, ...encodePayload(m.payload), qos: m.qos, retain: m.retain }));
    c.onDisconnect((reason) => {
      if (this.mqttClients.get(client) !== c) return;
      this.mqttClients.delete(client);
      this.droppedMqtt.add(client);
      this.send({ t: 'mqtt_gone', client, reason });
    });
  }

  private withMqtt(client: number, fn: (c: BrokerClient) => void): void {
    const c = this.mqttClients.get(client);
    if (!c) {
      if (!this.droppedMqtt.has(client)) this.onError(`MQTT client ${client} is not connected`);
      return;
    }
    try {
      fn(c);
    } catch (err) {
      this.onError(message(err));
    }
  }

  private reply(id: number, fn: () => unknown): void {
    let event: InboxEvent;
    try {
      event = { t: 'reply', id, ok: true, value: fn() ?? null };
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      event = { t: 'reply', id, ok: false, error: { type: e.name, message: e.message } };
    }
    this.send(event);
  }

  private call(fn: string, a: Record<string, unknown>): unknown {
    const str = (k: string) => String(a[k]);
    const qos = a.qos as QoS | undefined;
    switch (fn) {
      case 'node': {
        const node = this.graph.addNode(str('name'), a.namespace === undefined ? undefined : str('namespace'), PYTHON_OWNER);
        this.nodes.set(node.id, node);
        return { id: node.id, name: node.name, namespace: node.namespace, fqn: node.fqn };
      }
      case 'destroy_node': {
        const id = Number(a.node);
        this.graph.removeNode(id);
        this.nodes.delete(id);
        for (const [key, e] of this.ends) if (e.node === id) this.ends.delete(key);
        return null;
      }
      case 'publisher': {
        const pub = this.graph.createPublisher(this.node(a.node), str('topic'), str('type'), qos);
        return { id: this.add(a.node, pub), name: pub.topic };
      }
      case 'subscription': {
        const id = this.nextId++;
        const sub = this.graph.createSubscription(this.node(a.node), str('topic'), str('type'),
          (data) => this.send({ t: 'msg', sub: id, data }), qos);
        this.ends.set(id, { node: Number(a.node), end: sub });
        return { id, name: sub.topic };
      }
      case 'service': {
        const id = this.nextId++;
        const srv = this.graph.createService(this.node(a.node), str('name'), str('type'), (data) => this.forward(id, data));
        this.ends.set(id, { node: Number(a.node), end: srv });
        return { id, name: srv.service };
      }
      case 'client': {
        const cli = this.graph.createClient(this.node(a.node), str('name'), str('type'));
        return { id: this.add(a.node, cli), name: cli.service };
      }
      case 'destroy': {
        const id = Number(a.id);
        this.ends.get(id)?.end.destroy();
        this.ends.delete(id);
        return null;
      }
      case 'service_ready': return (this.end(a.id) as ServiceClient).isReady();
      case 'subscription_count': return (this.end(a.id) as Publisher).subscriptionCount();
      case 'count': {
        const node = this.node(a.node);
        const name = resolveName(str('topic'), node.namespace, node.name);
        const info = this.graph.topics().find((t) => t.name === name);
        return (a.kind === 'publishers' ? info?.publishers.length : info?.subscribers.length) ?? 0;
      }
      case 'topics': return this.graph.topics().map((t) => [t.name, t.types]);
      case 'services': return this.graph.services().map((s) => [s.name, s.types]);
      case 'nodes': return this.graph.nodes().map((n) => [n.name, n.namespace]);
      default: throw new Error(`Unknown bridge call "${fn}"`);
    }
  }

  private node(id: unknown): GraphNode {
    const node = this.nodes.get(Number(id));
    if (!node) throw new Error(`Node ${String(id)} was destroyed`);
    return node;
  }

  private end(id: unknown): Endpoint {
    const entry = this.ends.get(Number(id));
    if (!entry) throw new Error(`Endpoint ${String(id)} was destroyed`);
    return entry.end;
  }

  private add(node: unknown, end: Endpoint): number {
    const id = this.nextId++;
    this.ends.set(id, { node: Number(node), end });
    return id;
  }

  private publish(pub: number, data: Message): void {
    const p = this.ends.get(pub)?.end as Publisher | undefined;
    if (!p) return;
    try {
      p.publish(data);
    } catch (err) {
      this.onError(`Could not publish on ${p.topic}: ${message(err)}`);
    }
  }

  private forward(srv: number, data: Message): Promise<Message> {
    const call = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(call, { resolve, reject });
      this.send({ t: 'req', srv, call, data });
    });
  }

  private respond(call: number, data: Message | undefined, error: string | undefined): void {
    const w = this.waiting.get(call);
    if (!w) return;
    this.waiting.delete(call);
    if (error !== undefined) w.reject(new Error(error));
    else w.resolve(data ?? {});
  }

  private request(cli: number, call: number, data: Message): void {
    const client = this.ends.get(cli)?.end as ServiceClient | undefined;
    if (!client) {
      this.send({ t: 'res', call, ok: false, error: 'The client was destroyed' });
      return;
    }
    const run = this.run;
    client.call(data).then(
      (res) => { if (run === this.run) this.send({ t: 'res', call, ok: true, data: res }); },
      (err: unknown) => { if (run === this.run) this.send({ t: 'res', call, ok: false, error: message(err) }); },
    );
  }
}
