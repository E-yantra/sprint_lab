import { beforeEach, expect, it } from 'vitest';
import { MqttBroker } from '../../../src/mqtt/broker';
import { Graph, type Message } from '../../../src/ros/graph';
import { ENDED, PYTHON_OWNER, PythonHost, type BridgeOp, type InboxEvent } from '../../../src/python/host';
import { testInterfaces } from '../../helpers';

let graph: Graph;
let sent: InboxEvent[];
let errors: string[];
let host: PythonHost;
let broker: MqttBroker;
let nextId: number;
const flush = () => new Promise((r) => setTimeout(r, 0));

/** A bridge call as Python makes it; returns the reply event. */
function call(fn: string, args: Record<string, unknown> = {}): InboxEvent {
  const id = nextId++;
  host.handle({ op: 'call', id, fn, args });
  const reply = sent.find((e) => e.t === 'reply' && e.id === id);
  if (!reply) throw new Error(`no reply to ${fn}`);
  return reply;
}
const value = <T>(fn: string, args: Record<string, unknown> = {}): T => {
  const reply = call(fn, args);
  if (reply.t !== 'reply' || !reply.ok) throw new Error(`${fn} failed: ${JSON.stringify(reply)}`);
  return reply.value as T;
};

beforeEach(() => {
  graph = new Graph(testInterfaces());
  sent = [];
  errors = [];
  nextId = 1;
  broker = new MqttBroker();
  host = new PythonHost(graph, (e) => sent.push(e), (t) => errors.push(t), broker);
});

it('creates Python nodes as graph members owned by python', () => {
  const node = value<{ id: number; fqn: string; namespace: string }>('node', { name: 'talker', namespace: 'robot' });
  expect(node).toMatchObject({ name: 'talker', namespace: '/robot', fqn: '/robot/talker' });
  expect(graph.nodes().find((n) => n.id === node.id)?.owner).toBe(PYTHON_OWNER);
});

it('turns a refused request into an error reply naming the error type', () => {
  expect(call('node', { name: '9bad' })).toMatchObject({ t: 'reply', ok: false, error: { type: 'RosNameError' } });
  const node = value<{ id: number }>('node', { name: 'n' });
  graph.createPublisher(graph.addNode('ts', '/', 'test'), '/x', 'std_msgs/msg/Int32');
  expect(call('publisher', { node: node.id, topic: '/x', type: 'std_msgs/msg/String' }))
    .toMatchObject({ ok: false, error: { type: 'GraphError', message: expect.stringContaining('already has type') as string } });
  expect(call('frobnicate')).toMatchObject({ ok: false, error: { message: 'Unknown bridge call "frobnicate"' } });
});

it('publishes from Python into the graph, checking the message there', () => {
  const node = value<{ id: number }>('node', { name: 'n', namespace: '/ns' });
  const got: Message[] = [];
  graph.createSubscription(graph.addNode('ts', '/', 'test'), '/ns/chatter', 'std_msgs/msg/String', (m) => got.push(m));
  const pub = value<{ id: number; name: string }>('publisher', { node: node.id, topic: 'chatter', type: 'std_msgs/msg/String' });
  expect(pub.name).toBe('/ns/chatter');
  host.handle({ op: 'publish', pub: pub.id, data: { data: 'hi' } });
  expect(got).toEqual([{ data: 'hi' }]);
  host.handle({ op: 'publish', pub: pub.id, data: { text: 'x' } } as BridgeOp);
  expect(errors[0]).toMatch(/^Could not publish on \/ns\/chatter: text: std_msgs\/msg\/String has no field "text"/);
});

it('sends the graph\'s messages to Python subscriptions', () => {
  const node = value<{ id: number }>('node', { name: 'n' });
  const sub = value<{ id: number }>('subscription', { node: node.id, topic: '/numbers', type: 'std_msgs/msg/Int32' });
  graph.createPublisher(graph.addNode('ts', '/', 'test'), '/numbers', 'std_msgs/msg/Int32').publish({ data: 7 });
  expect(sent.at(-1)).toEqual({ t: 'msg', sub: sub.id, data: { data: 7 } });
});

it('forwards service requests to Python and returns its response to the caller', async () => {
  const node = value<{ id: number }>('node', { name: 'n' });
  const srv = value<{ id: number }>('service', { node: node.id, name: '/add', type: 'example_interfaces/srv/AddTwoInts' });
  const client = graph.createClient(graph.addNode('ts', '/', 'test'), '/add', 'example_interfaces/srv/AddTwoInts');
  const answer = client.call({ a: 2, b: 3 });
  await flush();
  const req = sent.at(-1) as Extract<InboxEvent, { t: 'req' }>;
  expect(req).toMatchObject({ t: 'req', srv: srv.id, data: { a: 2, b: 3 } });
  host.handle({ op: 'respond', call: req.call, data: { sum: 5 } });
  expect(await answer).toEqual({ sum: 5 });
  const failing = client.call({ a: 1, b: 1 });
  await flush();
  host.handle({ op: 'respond', call: (sent.at(-1) as Extract<InboxEvent, { t: 'req' }>).call, error: 'boom' });
  await expect(failing).rejects.toThrow('boom');
});

it('makes Python\'s service calls and sends back the response or the error', async () => {
  const ts = graph.addNode('ts', '/', 'test');
  graph.createService(ts, '/add', 'example_interfaces/srv/AddTwoInts', (req) => ({ sum: Number(req.a) + Number(req.b) }));
  const node = value<{ id: number }>('node', { name: 'n' });
  const cli = value<{ id: number }>('client', { node: node.id, name: '/add', type: 'example_interfaces/srv/AddTwoInts' });
  expect(value('service_ready', { id: cli.id })).toBe(true);
  host.handle({ op: 'request', cli: cli.id, call: 41, data: { a: 4, b: 5 } });
  await flush();
  expect(sent.at(-1)).toEqual({ t: 'res', call: 41, ok: true, data: { sum: 9 } });
  const missing = value<{ id: number }>('client', { node: node.id, name: '/nobody', type: 'std_srvs/srv/Trigger' });
  expect(value('service_ready', { id: missing.id })).toBe(false);
  host.handle({ op: 'request', cli: missing.id, call: 42, data: {} });
  await flush();
  expect(sent.at(-1)).toEqual({ t: 'res', call: 42, ok: false, error: 'Service /nobody is not available' });
});

it('answers graph questions: counts, topics, services and nodes', () => {
  const node = value<{ id: number }>('node', { name: 'n' });
  const pub = value<{ id: number }>('publisher', { node: node.id, topic: '/t', type: 'std_msgs/msg/Int32' });
  graph.createSubscription(graph.addNode('ts', '/', 'test'), '/t', 'std_msgs/msg/Int32', () => undefined);
  expect(value('subscription_count', { id: pub.id })).toBe(1);
  expect(value('count', { node: node.id, topic: 't', kind: 'publishers' })).toBe(1);
  expect(value('count', { node: node.id, topic: '/t', kind: 'subscribers' })).toBe(1);
  expect(value<Array<[string, string[]]>>('topics')).toContainEqual(['/t', ['std_msgs/msg/Int32']]);
  expect(value<Array<[string, string]>>('nodes')).toEqual(expect.arrayContaining([['n', '/'], ['ts', '/']]));
  expect(value<Array<[string, string[]]>>('services')).toEqual([]);
});

it('destroys endpoints and nodes on request', () => {
  const node = value<{ id: number }>('node', { name: 'n' });
  const pub = value<{ id: number }>('publisher', { node: node.id, topic: '/t', type: 'std_msgs/msg/Int32' });
  value('destroy', { id: pub.id });
  expect(graph.topics().find((t) => t.name === '/t')).toBeUndefined();
  value('destroy_node', { node: node.id });
  expect(graph.nodes().some((n) => n.name === 'n')).toBe(false);
});

it('logs to /rosout under the logger name Python gives', () => {
  const node = value<{ id: number }>('node', { name: 'talker', namespace: '/robot' });
  const logs: Message[] = [];
  graph.createSubscription(graph.addNode('ts', '/', 'test'), '/rosout', 'rcl_interfaces/msg/Log', (m) => logs.push(m));
  host.handle({ op: 'log', node: node.id, level: 30, name: 'robot.talker', text: 'careful' });
  expect(logs.at(-1)).toMatchObject({ level: 30, name: 'robot.talker', msg: 'careful' });
});

it('at the end of a run removes Python\'s nodes and fails the calls it never answered', async () => {
  const node = value<{ id: number }>('node', { name: 'n' });
  value('service', { node: node.id, name: '/slow', type: 'std_srvs/srv/Trigger' });
  const pending = graph.createClient(graph.addNode('ts', '/', 'test'), '/slow', 'std_srvs/srv/Trigger').call({});
  await flush();
  host.endRun();
  await expect(pending).rejects.toThrow(ENDED);
  expect(graph.nodes().filter((n) => n.owner === PYTHON_OWNER)).toEqual([]);
});

it('a response for an ended run is dropped', async () => {
  let answer!: (m: Message) => void;
  graph.createService(graph.addNode('ts', '/', 'test'), '/later', 'std_srvs/srv/Trigger', () => new Promise((r) => { answer = r; }));
  const node = value<{ id: number }>('node', { name: 'n' });
  const cli = value<{ id: number }>('client', { node: node.id, name: '/later', type: 'std_srvs/srv/Trigger' });
  host.handle({ op: 'request', cli: cli.id, call: 7, data: {} });
  await flush();
  host.endRun();
  const before = sent.length;
  answer({ success: true, message: 'late' });
  await flush();
  expect(sent.length).toBe(before);
});

it('connects Python MQTT clients to the broker and forwards their messages, text or binary', () => {
  host.handle({ op: 'mqtt_connect', client: 1, client_id: 'Controller' });
  host.handle({ op: 'mqtt_sub', client: 1, filter: 'pacbot/#', qos: 0 });
  const sim = broker.connect('sim');
  sim.publish('pacbot/sensors', '{"fl": 0.1}');
  sim.publish('pacbot/raw', new Uint8Array([0xff, 0x00, 0x41]));
  expect(sent.slice(-2)).toEqual([
    { t: 'mqtt', client: 1, topic: 'pacbot/sensors', text: '{"fl": 0.1}', qos: 0, retain: false },
    { t: 'mqtt', client: 1, topic: 'pacbot/raw', b64: '/wBB', qos: 0, retain: false },
  ]);
  expect(broker.stats().map((s) => s.id)).toContain('Controller');
});

it('publishes for Python, text or base64, with QoS and retain', () => {
  const got: Array<[string, number[], boolean]> = [];
  const sim = broker.connect('sim');
  sim.onMessage((m) => got.push([m.topic, [...m.payload], m.retain]));
  sim.subscribe('#');
  host.handle({ op: 'mqtt_connect', client: 1, client_id: 'py' });
  host.handle({ op: 'mqtt_pub', client: 1, topic: 'pacbot/wheel_vel', text: '{}', qos: 0, retain: false });
  host.handle({ op: 'mqtt_pub', client: 1, topic: 'bin', b64: '/wBB', qos: 1, retain: true });
  expect(got).toEqual([['pacbot/wheel_vel', [123, 125], false], ['bin', [255, 0, 65], false]]);
  const late: boolean[] = [];
  const c = broker.connect('late');
  c.onMessage((m) => late.push(m.retain));
  c.subscribe('bin');
  expect(late).toEqual([true]);
});

it('reports bad MQTT requests without throwing, and unsubscribes', () => {
  host.handle({ op: 'mqtt_pub', client: 9, topic: 't', text: 'x', qos: 0, retain: false });
  expect(errors.at(-1)).toMatch(/MQTT client 9 is not connected/);
  host.handle({ op: 'mqtt_connect', client: 1, client_id: 'py' });
  host.handle({ op: 'mqtt_sub', client: 1, filter: 'a/#/b', qos: 0 });
  expect(errors.at(-1)).toMatch(/Invalid subscription filter "a\/#\/b"/);
  host.handle({ op: 'mqtt_sub', client: 1, filter: 't', qos: 0 });
  host.handle({ op: 'mqtt_unsub', client: 1, filter: 't' });
  const before = sent.length;
  broker.connect('sim').publish('t', 'x');
  expect(sent.length).toBe(before);
});

it('tells Python when the broker drops its client, and disconnects Python clients when the run ends', () => {
  host.handle({ op: 'mqtt_connect', client: 1, client_id: 'Controller' });
  broker.connect('Controller'); // takeover
  expect(sent.at(-1)).toEqual({ t: 'mqtt_gone', client: 1, reason: 'another client connected with the same id' });
  host.handle({ op: 'mqtt_connect', client: 2, client_id: 'py2' });
  host.handle({ op: 'mqtt_disconnect', client: 2 });
  expect(broker.stats().map((s) => s.id)).not.toContain('py2');
  host.handle({ op: 'mqtt_connect', client: 3, client_id: 'py3' });
  host.endRun();
  expect(broker.stats().map((s) => s.id)).not.toContain('py3');
});

it('quietly ignores what a taken-over Python client sent before it heard it was dropped', () => {
  host.handle({ op: 'mqtt_connect', client: 1, client_id: 'Controller' });
  broker.connect('Controller'); // takeover: Python learns of it from the next mqtt_gone it reads
  host.handle({ op: 'mqtt_pub', client: 1, topic: 't', text: 'racing', qos: 0, retain: false });
  host.handle({ op: 'mqtt_sub', client: 1, filter: 't', qos: 0 });
  host.handle({ op: 'mqtt_disconnect', client: 1 });
  expect(errors).toEqual([]);
  host.handle({ op: 'mqtt_pub', client: 7, topic: 't', text: 'never connected', qos: 0, retain: false });
  expect(errors.at(-1)).toMatch(/MQTT client 7 is not connected/);
});

it('passes runtime notices from Python to the terminal', () => {
  const notes: string[] = [];
  const noted = new PythonHost(graph, (e) => sent.push(e), (t) => errors.push(t), broker, (t) => notes.push(t));
  noted.handle({ op: 'note', text: "Connected to the browser's MQTT broker (asked for localhost:1883)" });
  expect(notes).toEqual(["Connected to the browser's MQTT broker (asked for localhost:1883)"]);
});

it('without a broker, MQTT requests explain that MQTT is unavailable', () => {
  const lonely = new PythonHost(graph, (e) => sent.push(e), (t) => errors.push(t));
  lonely.handle({ op: 'mqtt_connect', client: 1, client_id: 'x' });
  expect(errors.at(-1)).toBe('MQTT is not available on this page');
});
