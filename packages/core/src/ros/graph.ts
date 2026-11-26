/**
 * The in-page ROS 2 graph: nodes, topics and services, shared by the simulated
 * controllers, the ros2 terminal and (Plan 2b) Python nodes. Messages are
 * checked and completed against the Lyrical definitions on every publish and
 * service call. Actions are built on top (actions.ts), as ROS 2 does.
 */
import { type Interfaces, type Message } from './messages';
import { fullyQualifiedNode, normalizeNamespace, resolveName, validateNodeName } from './names';

export type { Message } from './messages';

export type Owner = string;
export interface QoS {
  history: 'keep_last' | 'keep_all';
  depth: number;
  reliability: 'reliable' | 'best_effort';
  durability: 'volatile' | 'transient_local';
}
export const DEFAULT_QOS: QoS = { history: 'keep_last', depth: 10, reliability: 'reliable', durability: 'volatile' };
export interface RosTime { sec: number; nanosec: number }

export interface GraphNode {
  readonly id: number;
  readonly name: string;
  readonly namespace: string;
  readonly fqn: string;
  readonly owner: Owner;
}
export interface Endpoint { node: GraphNode; type: string; qos: QoS }
export interface TopicInfo { name: string; types: string[]; publishers: Endpoint[]; subscribers: Endpoint[] }
export interface ServiceInfo { name: string; types: string[]; servers: Endpoint[]; clients: Endpoint[] }

export interface Publisher {
  readonly topic: string;
  readonly type: string;
  publish(msg: Message): void;
  subscriptionCount(): number;
  destroy(): void;
}
export interface Subscription { readonly topic: string; readonly type: string; destroy(): void }
export interface ServiceServer { readonly service: string; readonly type: string; destroy(): void }
export interface ServiceClient {
  readonly service: string;
  readonly type: string;
  isReady(): boolean;
  call(request: Message): Promise<Message>;
  destroy(): void;
}

export const LogLevel = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40, FATAL: 50 } as const;

export class GraphError extends Error {
  override name = 'GraphError';
}

interface TopicEnd extends Endpoint {
  id: number;
  name: string;
  cb?: (msg: Message) => void;
  /** A transient-local publisher's last messages, for subscribers that join later. */
  latched?: Message[];
}

/** Most messages a keep_all transient-local publisher keeps for late subscribers. */
const KEEP_ALL_LATCHED = 1000;

/** The policy that stops a publisher's QoS from feeding a subscription's (DDS's rules), or null when it can. */
export function incompatiblePolicy(pub: QoS, sub: QoS): 'RELIABILITY' | 'DURABILITY' | null {
  if (pub.reliability === 'best_effort' && sub.reliability === 'reliable') return 'RELIABILITY';
  if (pub.durability === 'volatile' && sub.durability === 'transient_local') return 'DURABILITY';
  return null;
}
interface ServiceEnd extends Endpoint { id: number; name: string; handler?: (req: Message) => Message | Promise<Message> }

export class Graph {
  now: () => RosTime = () => ({ sec: 0, nanosec: 0 });
  onError: (err: unknown) => void = (err) => console.error(err);
  private nextId = 1;
  private readonly nodeMap = new Map<number, GraphNode>();
  private readonly pubs = new Map<number, TopicEnd>();
  private readonly subs = new Map<number, TopicEnd>();
  private readonly servers = new Map<number, ServiceEnd>();
  private readonly clients = new Map<number, ServiceEnd>();
  private readonly rosout = new Map<number, Publisher>();
  private readonly listeners = new Set<() => void>();
  private readonly queue: Array<() => void> = [];
  private delivering = false;

  constructor(readonly interfaces: Interfaces) {}

  addNode(name: string, namespace: string | undefined, owner: Owner): GraphNode {
    validateNodeName(name);
    const ns = normalizeNamespace(namespace);
    const node: GraphNode = Object.freeze({ id: this.nextId++, name, namespace: ns, fqn: fullyQualifiedNode(ns, name), owner });
    this.nodeMap.set(node.id, node);
    this.rosout.set(node.id, this.createPublisher(node, '/rosout', 'rcl_interfaces/msg/Log', { ...DEFAULT_QOS, depth: 1000 }));
    this.changed();
    return node;
  }

  removeNode(id: number): void {
    if (!this.nodeMap.delete(id)) return;
    this.rosout.delete(id);
    for (const table of [this.pubs, this.subs, this.servers, this.clients] as Array<Map<number, Endpoint>>) {
      for (const [key, end] of table) if (end.node.id === id) table.delete(key);
    }
    this.changed();
  }

  removeOwner(owner: Owner): void {
    for (const node of this.nodes()) if (node.owner === owner) this.removeNode(node.id);
  }

  hasNode(id: number): boolean {
    return this.nodeMap.has(id);
  }

  nodes(): GraphNode[] {
    return [...this.nodeMap.values()];
  }

  createPublisher(node: GraphNode, topic: string, type: string, qos: QoS = DEFAULT_QOS): Publisher {
    const end = this.addTopicEnd(this.pubs, node, topic, type, qos);
    return {
      topic: end.name,
      type: end.type,
      publish: (msg) => {
        if (!this.pubs.has(end.id)) throw new GraphError(`Publisher on ${end.name} was destroyed`);
        const full = this.interfaces.fill(end.type, msg);
        if (end.latched) {
          end.latched.push(full);
          const keep = end.qos.history === 'keep_all' ? KEEP_ALL_LATCHED : Math.max(1, end.qos.depth);
          if (end.latched.length > keep) end.latched.splice(0, end.latched.length - keep);
        }
        const targets = [...this.subs.values()].filter((s) => s.name === end.name && s.type === end.type
          && incompatiblePolicy(end.qos, s.qos) === null);
        this.enqueue(() => {
          for (const s of targets) {
            if (!this.subs.has(s.id)) continue;
            try {
              s.cb!(structuredClone(full));
            } catch (err) {
              this.onError(err);
            }
          }
        });
      },
      subscriptionCount: () => [...this.subs.values()].filter((s) => s.name === end.name && s.type === end.type).length,
      destroy: () => this.drop(this.pubs, end.id),
    };
  }

  createSubscription(node: GraphNode, topic: string, type: string, cb: (msg: Message) => void, qos: QoS = DEFAULT_QOS): Subscription {
    const end = this.addTopicEnd(this.subs, node, topic, type, qos);
    end.cb = cb;
    if (end.qos.durability === 'transient_local') {
      for (const p of this.pubs.values()) {
        if (p.name !== end.name || p.type !== end.type || !p.latched || incompatiblePolicy(p.qos, end.qos)) continue;
        for (const msg of p.latched) {
          this.enqueue(() => {
            if (!this.subs.has(end.id)) return;
            try {
              cb(structuredClone(msg));
            } catch (err) {
              this.onError(err);
            }
          });
        }
      }
    }
    return { topic: end.name, type: end.type, destroy: () => this.drop(this.subs, end.id) };
  }

  createService(node: GraphNode, name: string, type: string, handler: (req: Message) => Message | Promise<Message>): ServiceServer {
    const end = this.addServiceEnd(node, name, type);
    const existing = [...this.servers.values()].find((s) => s.name === end.name);
    if (existing) throw new GraphError(`Service ${end.name} already has a server (${existing.node.fqn})`);
    end.handler = handler;
    this.servers.set(end.id, end);
    this.changed();
    return { service: end.name, type: end.type, destroy: () => this.drop(this.servers, end.id) };
  }

  createClient(node: GraphNode, name: string, type: string): ServiceClient {
    const end = this.addServiceEnd(node, name, type);
    this.clients.set(end.id, end);
    this.changed();
    const def = this.interfaces.service(end.type);
    return {
      service: end.name,
      type: end.type,
      isReady: () => this.findServer(end.name) !== undefined,
      call: async (request) => {
        if (!this.clients.has(end.id)) throw new GraphError(`Client for ${end.name} was destroyed`);
        const server = this.findServer(end.name);
        if (!server) throw new GraphError(`Service ${end.name} is not available`);
        const req = this.interfaces.fill(def.request, request);
        const res = await server.handler!(req);
        return this.interfaces.fill(def.response, res);
      },
      destroy: () => this.drop(this.clients, end.id),
    };
  }

  /** Publish a log line on /rosout; `name` is the logger name (default: the node's name). */
  log(node: GraphNode, level: number, text: string, name: string = node.name): void {
    this.rosout.get(node.id)?.publish({ stamp: this.now(), level, name, msg: text });
  }

  topics(): TopicInfo[] {
    const map = new Map<string, TopicInfo>();
    const entry = (name: string) => {
      let info = map.get(name);
      if (!info) map.set(name, (info = { name, types: [], publishers: [], subscribers: [] }));
      return info;
    };
    for (const p of this.pubs.values()) entry(p.name).publishers.push(this.endpoint(p));
    for (const s of this.subs.values()) entry(s.name).subscribers.push(this.endpoint(s));
    return this.finish(map, (i) => [...i.publishers, ...i.subscribers]);
  }

  services(): ServiceInfo[] {
    const map = new Map<string, ServiceInfo>();
    const entry = (name: string) => {
      let info = map.get(name);
      if (!info) map.set(name, (info = { name, types: [], servers: [], clients: [] }));
      return info;
    };
    for (const s of this.servers.values()) entry(s.name).servers.push(this.endpoint(s));
    for (const c of this.clients.values()) entry(c.name).clients.push(this.endpoint(c));
    return this.finish(map, (i) => [...i.servers, ...i.clients]);
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private finish<T extends { name: string; types: string[] }>(map: Map<string, T>, ends: (i: T) => Endpoint[]): T[] {
    const list = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const info of list) info.types = [...new Set(ends(info).map((e) => e.type))];
    return list;
  }

  private endpoint(e: Endpoint): Endpoint {
    return { node: e.node, type: e.type, qos: e.qos };
  }

  private requireNode(node: GraphNode): void {
    if (!this.nodeMap.has(node.id)) throw new GraphError(`Node ${node.fqn} was destroyed`);
  }

  private addTopicEnd(table: Map<number, TopicEnd>, node: GraphNode, topic: string, type: string, qos: QoS): TopicEnd {
    this.requireNode(node);
    const name = resolveName(topic, node.namespace, node.name);
    const full = this.interfaces.resolve(type, 'msg');
    for (const other of [...this.pubs.values(), ...this.subs.values()]) {
      if (other.name === name && other.type !== full) {
        throw new GraphError(`Topic ${name} already has type ${other.type}; cannot use ${full} on it`);
      }
    }
    const end: TopicEnd = { id: this.nextId++, name, node, type: full, qos: { ...qos } };
    if (table === this.pubs && end.qos.durability === 'transient_local') end.latched = [];
    table.set(end.id, end);
    this.warnIncompatible(end, table === this.pubs);
    this.changed();
    return end;
  }

  /** rclpy's default warnings, on both nodes, for each pair the new endpoint cannot talk to. */
  private warnIncompatible(end: TopicEnd, isPublisher: boolean): void {
    const others = isPublisher ? this.subs : this.pubs;
    for (const other of others.values()) {
      if (other.name !== end.name || other.type !== end.type) continue;
      const [pub, sub] = isPublisher ? [end, other] : [other, end];
      const policy = incompatiblePolicy(pub.qos, sub.qos);
      if (!policy) continue;
      this.log(sub.node, LogLevel.WARN, `New publisher discovered on topic '${end.name}', offering incompatible QoS. `
        + `No messages will be received from it. Last incompatible policy: ${policy}`);
      this.log(pub.node, LogLevel.WARN, `New subscription discovered on topic '${end.name}', requesting incompatible QoS. `
        + `No messages will be sent to it. Last incompatible policy: ${policy}`);
    }
  }

  private addServiceEnd(node: GraphNode, name: string, type: string): ServiceEnd {
    this.requireNode(node);
    const resolved = resolveName(name, node.namespace, node.name);
    const full = this.interfaces.resolve(type, 'srv');
    for (const other of [...this.servers.values(), ...this.clients.values()]) {
      if (other.name === resolved && other.type !== full) {
        throw new GraphError(`Service ${resolved} already has type ${other.type}; cannot use ${full} on it`);
      }
    }
    return { id: this.nextId++, name: resolved, node, type: full, qos: { ...DEFAULT_QOS } };
  }

  private findServer(name: string): ServiceEnd | undefined {
    return [...this.servers.values()].find((s) => s.name === name);
  }

  private drop(table: Map<number, unknown>, id: number): void {
    if (table.delete(id)) this.changed();
  }

  private enqueue(job: () => void): void {
    this.queue.push(job);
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
