import { afterAll, beforeAll, expect, it } from 'vitest';
import type { BrokerMessage } from '../../src/mqtt/broker';
import { PyHarness } from './harness';

let py: PyHarness;
beforeAll(async () => {
  py = new PyHarness();
  await py.start();
}, 60_000);
afterAll(() => py.dispose());

const text = (m: BrokerMessage) => new TextDecoder().decode(m.payload);
/** A page-side client that records what it receives. */
function pageClient(id: string, filter = '#') {
  const c = py.broker.connect(id);
  const got: BrokerMessage[] = [];
  c.onMessage((m) => got.push(m));
  c.subscribe(filter);
  return { c, got };
}

it('connects to the in-page broker whatever the address, publishes and receives', async () => {
  const sim = pageClient('sim', 'pacbot/wheel_vel');
  const running = py.run(`
import json
import paho.mqtt.client as mqtt

def on_message(client, userdata, msg):
    print('got', msg.topic, msg.payload, msg.retain)
    client.publish('pacbot/wheel_vel', json.dumps({"left": 1.0, "right": -1.0}))

client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="Controller")
client.on_message = on_message
client.connect("localhost", 1883, 60)
client.subscribe("pacbot/sensors")
print('ready')
client.loop_forever()
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.id === 'Controller' && s.subscriptions.includes('pacbot/sensors')));
  py.broker.connect('sim-pub').publish('pacbot/sensors', '{"fl": 0.1}');
  await py.waitFor(() => sim.got.length === 1);
  expect(text(sim.got[0])).toBe('{"left": 1.0, "right": -1.0}');
  expect(py.text('system')).toContain("Connected to the browser's MQTT broker (asked for localhost:1883)");
  expect(py.text('out')).toContain(`got pacbot/sensors b'{"fl": 0.1}' False`);
  await py.stop(running);
  expect(py.broker.stats().some((s) => s.id === 'Controller')).toBe(false);
});

it('calls callbacks with paho 2.1 signatures for both callback API versions', async () => {
  expect(await py.exec(`
import paho.mqtt.client as mqtt
from paho.mqtt.enums import CallbackAPIVersion
seen = []
v1 = mqtt.Client()
v1.on_connect = lambda c, u, flags, rc: seen.append(('v1 connect', flags, rc))
v1.on_subscribe = lambda c, u, mid, granted: seen.append(('v1 subscribe', mid, granted))
v1.on_publish = lambda c, u, mid: seen.append(('v1 publish', mid))
v1.connect('broker.example', 1884)
v1.subscribe([('a', 0), ('b', 1)])
info = v1.publish('a', 'x')
v1.loop(0)
v2 = mqtt.Client(CallbackAPIVersion.VERSION2)
v2.on_connect = lambda c, u, flags, rc, props: seen.append(('v2 connect', flags.session_present, rc == 0, str(rc), rc.is_failure))
v2.on_subscribe = lambda c, u, mid, rcs, props: seen.append(('v2 subscribe', [r.value for r in rcs]))
v2.on_publish = lambda c, u, mid, rc, props: seen.append(('v2 publish', rc == 'Success'))
v2.connect('localhost')
v2.subscribe('a', qos=2)
v2.publish('a', 'y')
v2.loop(0)
for s in seen:
    print(s)
print(info.rc, info.mid, info.is_published(), [int(x) for x in info])
`)).toEqual([
    "('v1 connect', {'session present': 0}, 0)",
    "('v1 subscribe', 1, (0, 1))",
    "('v1 publish', 2)",
    "('v2 connect', False, True, 'Success', False)",
    "('v2 subscribe', [2])",
    "('v2 publish', True)",
    '0 2 True [0, 2]',
  ]);
});

it('gives late subscribers retained messages, and an empty retained message clears them', async () => {
  const sim = py.broker.connect('sim-retain');
  sim.publish('robot/pose', '{"row": 6}', { retain: true });
  expect(await py.exec(`
import paho.mqtt.client as mqtt
got = []
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.on_message = lambda cl, u, m: got.append((m.topic, m.payload.decode(), m.retain))
c.connect('localhost')
c.subscribe('robot/pose')
c.loop(0.5)
print(got)
c.publish('robot/pose', None, retain=True)
c.disconnect()
`)).toEqual(["[('robot/pose', '{\"row\": 6}', True)]"]);
  const later: string[] = [];
  const probe = py.broker.connect('probe');
  probe.onMessage((m) => later.push(m.topic));
  probe.subscribe('robot/pose');
  expect(later).toEqual([]);
});

it('loop_start delivers messages while the program sleeps, and loop_stop ends that', async () => {
  const sim = py.broker.connect('sim-bg');
  const running = py.run(`
import time
import paho.mqtt.client as mqtt
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="Controller")
client.on_message = lambda c, u, m: print('bg', m.payload.decode())
client.connect("localhost", 1883, 60)
client.subscribe([("bot/cmd", 0), ("pellets/pose", 0)])
client.loop_start()
print('ready')
try:
    while True:
        time.sleep(0.2)
except KeyboardInterrupt:
    pass
finally:
    client.loop_stop()
    client.disconnect()
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.id === 'Controller' && s.subscriptions.length === 2));
  sim.publish('bot/cmd', '1');
  sim.publish('pellets/pose', '[[1, 2]]');
  await py.waitFor(() => py.text('out').includes('bg [[1, 2]]'));
  expect(py.text('out')).toContain('bg 1');
  expect((await py.stop(running)).ok).toBe(true);
});

it('loop_forever ends when a callback disconnects; loop(timeout) waits about that long', async () => {
  const running = py.run(`
import time
import paho.mqtt.client as mqtt
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.on_disconnect = lambda cl, u, flags, rc, props: print('disconnected', flags.is_disconnect_packet_from_server, rc)
def on_message(cl, u, m):
    print('result', m.payload.decode())
    cl.disconnect()
c.on_message = on_message
c.connect('localhost')
c.subscribe('pacbot/result')
t0 = time.monotonic()
c.loop(0.3)
print('waited', round(time.monotonic() - t0, 1))
print('ready')
c.loop_forever()
print('loop_forever returned')
`);
  await py.waitFor('ready');
  py.broker.connect('sim-result').publish('pacbot/result', '{"solved": true}');
  const result = await running;
  expect(result.ok).toBe(true);
  expect(py.text('out').split('\n')).toEqual(expect.arrayContaining([
    'waited 0.3', 'result {"solved": true}', 'disconnected False Normal disconnection', 'loop_forever returned',
  ]));
});

it('message_callback_add takes matching messages, on_message gets the rest', async () => {
  const running = py.run(`
import paho.mqtt.client as mqtt
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.message_callback_add('pacbot/+', lambda cl, u, m: print('pacbot handler', m.topic))
c.on_message = lambda cl, u, m: print('default', m.topic)
c.connect('localhost')
c.subscribe('#')
print('ready')
c.loop_forever()
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.subscriptions.includes('#') && s.id.startsWith('paho-')));
  const sim = py.broker.connect('sim-cb');
  sim.publish('pacbot/ghost', '{}');
  sim.publish('other', 'x');
  await py.waitFor('default other');
  expect(py.text('out')).toContain('pacbot handler pacbot/ghost');
  expect(py.text('out')).not.toContain('default pacbot/ghost');
  await py.stop(running);
});

it('checks topics, payloads and the client id the way paho does', async () => {
  expect(await py.exec(`
import paho.mqtt.client as mqtt
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
info = c.publish('t', 'x')
print('before connect', info.rc == mqtt.MQTT_ERR_NO_CONN)
c.connect('localhost')
for bad in (lambda: c.publish('a/+', 'x'), lambda: c.publish('', 'x'), lambda: c.subscribe('a/#/b'), lambda: c.subscribe('t', qos=3)):
    try:
        bad()
    except ValueError as e:
        print('ValueError:', e)
try:
    c.publish('t', object())
except TypeError as e:
    print('TypeError:', e)
try:
    mqtt.Client("Controller")
except ValueError as e:
    print('ValueError:', str(e)[:33])
print(mqtt.topic_matches_sub('pacbot/#', 'pacbot/sensors'), mqtt.error_string(mqtt.MQTT_ERR_NO_CONN))
`)).toEqual([
    'before connect True',
    'ValueError: Publish topic cannot contain wildcards.',
    'ValueError: Invalid topic.',
    'ValueError: Invalid subscription filter.',
    'ValueError: Invalid QoS level.',
    'TypeError: payload must be a string, bytearray, int, float or None.',
    'ValueError: Unsupported callback API version:',
    'True The client is not currently connected.',
  ]);
});

it('converts payloads as paho does, and binary payloads arrive byte for byte', async () => {
  const sim = pageClient('sim-bytes', 'p/#');
  const running = py.run(`
import paho.mqtt.client as mqtt
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.on_message = lambda cl, u, m: print('in', list(m.payload))
c.connect('localhost')
c.subscribe('in')
for p in ('text', b'\\xff\\x00A', bytearray(b'ba'), 5, 2.5, None):
    c.publish('p/out', p)
print('ready')
c.loop_forever()
`);
  await py.waitFor('ready');
  await py.waitFor(() => sim.got.length === 6);
  expect(sim.got.map((m) => [...m.payload])).toEqual([
    [116, 101, 120, 116], [255, 0, 65], [98, 97], [53], [50, 46, 53], [],
  ]);
  await py.waitFor(() => py.broker.stats().some((s) => s.subscriptions.includes('in')));
  py.broker.connect('sim-bin').publish('in', new Uint8Array([0, 255, 128]));
  await py.waitFor('in [0, 255, 128]');
  await py.stop(running);
});

it('a program receives its own publication once', async () => {
  expect(await py.exec(`
import paho.mqtt.client as mqtt
got = []
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.on_message = lambda cl, u, m: got.append(m.payload)
c.connect('localhost')
c.subscribe('echo')
c.publish('echo', 'me')
c.loop(0.3)
print(got)
`)).toEqual(["[b'me']"]);
});

it('a program that only publishes and exits still delivers', async () => {
  const sim = pageClient('sim-fire', 'fire');
  await py.exec(`
import paho.mqtt.client as mqtt
c = mqtt.Client()
c.connect('localhost')
c.publish('fire', 'and forget')
`);
  expect(sim.got.map(text)).toEqual(['and forget']);
});

it('a 200 KB payload round-trips', async () => {
  const sim = pageClient('sim-big', 'big/back');
  const running = py.run(`
import paho.mqtt.client as mqtt
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.on_message = lambda cl, u, m: cl.publish('big/back', m.payload)
c.connect('localhost')
c.subscribe('big/in')
print('ready')
c.loop_forever()
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.subscriptions.includes('big/in')));
  const big = 'x'.repeat(200_000);
  py.broker.connect('sim-big-pub').publish('big/in', big);
  await py.waitFor(() => sim.got.length === 1);
  expect(text(sim.got[0])).toBe(big);
  await py.stop(running);
});

it('drops the oldest messages beyond 1000 and says so once at the end of the run', async () => {
  const running = py.run(`
import time
import paho.mqtt.client as mqtt
got = []
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.on_message = lambda cl, u, m: got.append(int(m.payload))
c.connect('localhost')
c.subscribe('flood')
print('ready')
time.sleep(1.0)  # no loop running: messages pile up
c.loop(0)
print(len(got), got[0], got[-1])
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.subscriptions.includes('flood')));
  const sim = py.broker.connect('sim-flood');
  for (let i = 0; i < 3000; i += 1) sim.publish('flood', String(i));
  expect((await running).ok).toBe(true);
  expect(py.text('out')).toContain('1000 2000 2999');
  expect(py.text('system')).toContain('Python could not keep up: 2000 MQTT messages were dropped (the oldest unread)');
});

it('a takeover disconnects the program\'s client with paho 2.1\'s codes for each protocol and API version', async () => {
  const running = py.run(`
import paho.mqtt.client as mqtt
V1, V2 = mqtt.CallbackAPIVersion.VERSION1, mqtt.CallbackAPIVersion.VERSION2
out = {}
def make(name, api, proto, cb):
    c = mqtt.Client(api, client_id=name, protocol=proto)
    c.on_disconnect = cb
    c.connect('localhost')
    return c
clients = [
    make('v2_311', V2, mqtt.MQTTv311, lambda cl, u, flags, rc, props: out.update(v2_311=(flags.is_disconnect_packet_from_server, str(rc), int(rc)))),
    make('v2_5', V2, mqtt.MQTTv5, lambda cl, u, flags, rc, props: out.update(v2_5=(flags.is_disconnect_packet_from_server, str(rc), int(rc)))),
    make('v1_311', V1, mqtt.MQTTv311, lambda cl, u, rc: out.update(v1_311=int(rc))),
    make('v1_5', V1, mqtt.MQTTv5, lambda cl, u, rc, props: out.update(v1_5=(str(rc), int(rc)))),
]
print('ready')
while len(out) < 4:
    for c in clients:
        c.loop(0.05)
for k in sorted(out):
    print(k, out[k])
info = clients[0].publish('after', '1')
print('rc', int(info.rc))
try:
    info.wait_for_publish()
except RuntimeError as e:
    print('raised', e)
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().filter((s) => /^v[12]_/.test(s.id)).length === 4);
  for (const id of ['v2_311', 'v2_5', 'v1_311', 'v1_5']) py.broker.connect(id);
  const result = await running;
  expect(result.error, py.text()).toBeUndefined();
  expect(py.text('out')).toContain([
    'v1_311 7',
    "v1_5 ('Session taken over', 142)",
    "v2_311 (False, 'Unspecified error', 128)",
    "v2_5 (True, 'Session taken over', 142)",
    'rc 4',
    'raised Message publish failed: The client is not currently connected.',
  ].join('\n'));
  expect(py.text('err')).toBe('');
});

it('time.sleep(0) gives loop_start() clients a turn', async () => {
  const running = py.run(`
import time
import paho.mqtt.client as mqtt
got = []
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.on_message = lambda cl, u, m: got.append(m.payload.decode())
c.connect('localhost')
c.subscribe('tick')
c.loop_start()
print('ready')
end = time.monotonic() + 5
while not got and time.monotonic() < end:
    time.sleep(0)
print('got', got)
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.subscriptions.includes('tick')));
  py.broker.connect('ticker').publish('tick', 'now');
  expect((await running).error, py.text()).toBeUndefined();
  expect(py.text('out')).toContain("got ['now']");
});

it('after disconnect() no queued message reaches on_message, and a v1 MQTT 5 client gets (rc, properties)', async () => {
  const running = py.run(`
import paho.mqtt.client as mqtt
from simlab import bridge
got = []
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION1, protocol=mqtt.MQTTv5)
c.on_message = lambda cl, u, m: got.append(m.payload.decode())
c.on_disconnect = lambda cl, u, rc, props: print('disconnected', int(rc), props)
c.connect('localhost')
c.subscribe('q')
c.loop(0)
print('ready')
while len(c._inbox) < 3:
    bridge.idle(0.05)  # messages arrive, but no loop hands them out yet
c.disconnect()
c.loop_forever()
print('got', got)
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.subscriptions.includes('q')));
  const sim = py.broker.connect('sim-q');
  for (const n of ['1', '2', '3']) sim.publish('q', n);
  expect((await running).error, py.text()).toBeUndefined();
  expect(py.text('out')).toContain('disconnected 0 None');
  expect(py.text('out')).toContain('got []');
});

it('a forced stop still reports the MQTT messages Python dropped', async () => {
  const running = py.run(`
import paho.mqtt.client as mqtt
from simlab import bridge
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.connect('localhost')
c.subscribe('burst')
c.loop(0)
print('ready')
while not c._inbox or c._inbox[-1].payload != b'1499':
    bridge.idle(0.05)  # no loop hands messages out: beyond 1000 the oldest are dropped
print('flooded')
while True:
    try:
        while True:
            pass
    except KeyboardInterrupt:
        pass
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.subscriptions.includes('burst')));
  const sim = py.broker.connect('sim-burst');
  for (let i = 0; i < 1500; i += 1) sim.publish('burst', String(i));
  await py.waitFor('flooded');
  const result = await py.stop(running);
  expect(result.forced).toBe(true);
  expect(py.text('system')).toContain('Python could not keep up: 500 MQTT messages were dropped (the oldest unread)');
  await py.runtime.load();
}, 60_000);

it('a loop_start client keeps receiving while rclpy spins in the same program', async () => {
  const running = py.run(`
import time
import rclpy
import paho.mqtt.client as mqtt
got = []
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.on_message = lambda cl, u, m: got.append(m.payload)
c.connect('localhost')
c.subscribe('mix')
c.loop_start()
rclpy.init()
node = rclpy.create_node('mixer')
print('ready')
end = time.monotonic() + 3.0
while time.monotonic() < end and len(got) < 50:
    rclpy.spin_once(node, timeout_sec=0.1)
print('got', len(got))
`);
  await py.waitFor('ready');
  await py.waitFor(() => py.broker.stats().some((s) => s.subscriptions.includes('mix')));
  const sim = py.broker.connect('sim-mix');
  for (let i = 0; i < 50; i += 1) sim.publish('mix', String(i));
  expect((await running).ok).toBe(true);
  expect(py.text('out')).toContain('got 50');
  expect(py.text('system')).not.toContain('could not keep up');
});

it('publishing without ever running a loop does not pile up callbacks', async () => {
  expect(await py.exec(`
import paho.mqtt.client as mqtt
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.connect('localhost')
for i in range(5000):
    c.publish('sensor', str(i))
print(len(c._acks) < 10)
`)).toEqual(['True']);
});

