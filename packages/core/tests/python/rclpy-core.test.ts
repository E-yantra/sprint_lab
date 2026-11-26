import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { type Message } from '../../src/ros/graph';
import { PyHarness } from './harness';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let py: PyHarness;
beforeAll(async () => {
  py = new PyHarness();
  await py.start();
}, 60_000);
afterAll(() => py.dispose());
beforeEach(() => {
  py.speed = 1;
});

const SPIN = `
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
finally:
    node.destroy_node()
    rclpy.try_shutdown()
`;

it('a node publishes and subscribes through the page\'s graph', async () => {
  const ts = py.graph.addNode('ts_node', '/', 'test');
  const got: Message[] = [];
  py.graph.createSubscription(ts, '/chatter', 'std_msgs/msg/String', (m) => got.push(m));
  const pub = py.graph.createPublisher(ts, '/echo_in', 'std_msgs/msg/String');
  const running = py.run(`
import rclpy
from rclpy.node import Node
from std_msgs.msg import String

class Echo(Node):
    def __init__(self):
        super().__init__('echo')
        self.pub = self.create_publisher(String, 'chatter', 10)
        self.create_subscription(String, '/echo_in', self.on_msg, 10)

    def on_msg(self, msg):
        print('got', msg.data)
        self.pub.publish(String(data=msg.data.upper()))

rclpy.init()
node = Echo()
print('ready', node.get_fully_qualified_name())
${SPIN}`);
  await py.waitFor('ready /echo');
  pub.publish({ data: 'hi' });
  await py.waitFor(() => got.length === 1);
  expect(got).toEqual([{ data: 'HI' }]);
  expect(py.text('out')).toContain('got hi');
  expect(py.graph.nodes().map((n) => n.fqn)).toContain('/echo');
  expect((await py.stop(running)).ok).toBe(true);
  expect(py.graph.nodes().map((n) => n.fqn)).not.toContain('/echo');
});

it('a slow subscriber keeps only the newest `depth` messages', async () => {
  const pub = py.graph.createPublisher(py.graph.addNode('numbers', '/', 'test'), '/numbers', 'std_msgs/msg/Int32');
  const running = py.run(`
import time
import rclpy
from std_msgs.msg import Int32
rclpy.init()
node = rclpy.create_node('slow')
got = []
node.create_subscription(Int32, '/numbers', lambda m: got.append(m.data), 2)
print('ready')
time.sleep(0.5)
for _ in range(5):
    rclpy.spin_once(node, timeout_sec=0.05)
print(got)
`);
  await py.waitFor('ready');
  for (let i = 1; i <= 5; i += 1) pub.publish({ data: i });
  expect((await running).ok).toBe(true);
  expect(py.text('out').split('\n').at(-1)).toBe('[4, 5]');
});

it('a rate.sleep() loop that never spins keeps only the newest `depth` messages, not every one that arrived', async () => {
  const pub = py.graph.createPublisher(py.graph.addNode('flood_src', '/', 'test'), '/flood_in', 'std_msgs/msg/Int32');
  const running = py.run(`
import rclpy
from simlab import bridge
from std_msgs.msg import Int32
rclpy.init()
node = rclpy.create_node('sleepy')
got = []
sub = node.create_subscription(Int32, '/flood_in', lambda m: got.append(m.data), 10)
print('ready')
def arrived(event):
    return event['t'] == 'msg' and event['data']['data'] == 2000
rate = node.create_rate(50)
while not (any(arrived(e) for e in bridge._pending) or (sub._queue and sub._queue[-1][1]['data'] == 2000)):
    rate.sleep()
print('pending', len(bridge._pending), 'queued', len(sub._queue))
rclpy.spin_once(node, timeout_sec=0)
print(got)
`);
  await py.waitFor('ready');
  for (let i = 1; i <= 2000; i += 1) pub.publish({ data: i });
  const result = await running;
  expect(result.error, py.text()).toBeUndefined();
  expect(py.text('out')).toContain('pending 0 queued 10');
  expect(py.text('out').split('\n').at(-1)).toBe('[1991]');
});

it('NaN and infinities cross the bridge both ways', async () => {
  const ts = py.graph.addNode('nan_ts', '/', 'test');
  const got: Message[] = [];
  py.graph.createSubscription(ts, '/nan_out', 'std_msgs/msg/Float64MultiArray', (m) => got.push(m));
  const pub = py.graph.createPublisher(ts, '/nan_in', 'std_msgs/msg/Float64MultiArray');
  const running = py.run(`
import rclpy
from std_msgs.msg import Float64MultiArray
rclpy.init()
node = rclpy.create_node('nan_node')
out = node.create_publisher(Float64MultiArray, '/nan_out', 10)
def on_msg(m):
    print('in', list(m.data))
    raise KeyboardInterrupt
node.create_subscription(Float64MultiArray, '/nan_in', on_msg, 10)
out.publish(Float64MultiArray(data=[float('nan'), float('inf'), float('-inf'), 1.5]))
print('ready')
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
`);
  await py.waitFor('ready');
  await py.waitFor(() => got.length > 0);
  const data = got[0].data as number[];
  expect(Number.isNaN(data[0])).toBe(true);
  expect(data.slice(1)).toEqual([Infinity, -Infinity, 1.5]);
  pub.publish({ layout: { dim: [], data_offset: 0 }, data: [NaN, -Infinity, 2.5] });
  const result = await running;
  expect(result.error, py.text()).toBeUndefined();
  expect(py.text('out')).toContain('in [nan, -inf, 2.5]');
  expect(py.text('err')).toBe('');
});

it('rate.sleep() with nothing spinning warns once: on real ROS 2 its timer never fires', async () => {
  await py.exec(`
import rclpy
rclpy.init()
node = rclpy.create_node('looper')
rate = node.create_rate(20)
for _ in range(3):
    rate.sleep()
print('looped')
`);
  expect(py.text('out')).toBe('looped');
  const warnings = py.lines.filter((l) => l.text.startsWith('[WARN]'));
  expect(warnings).toHaveLength(1);
  expect(warnings[0].text).toMatch(/\[looper\]: rate\.sleep\(\) waits forever on real ROS 2 unless an executor spins the node in another thread/);
});

it('a transient-local subscription gets the latched message; an incompatible one gets nothing and a warning', async () => {
  const ts = py.graph.addNode('latch_src', '/', 'test');
  py.graph.createPublisher(ts, '/latched_map', 'std_msgs/msg/String',
    { history: 'keep_last', depth: 1, reliability: 'best_effort', durability: 'transient_local' }).publish({ data: 'map v1' });
  const out = await py.exec(`
import rclpy
from rclpy.qos import QoSProfile, DurabilityPolicy, ReliabilityPolicy
from std_msgs.msg import String
rclpy.init()
node = rclpy.create_node('latch_reader')
got, strict = [], []
node.create_subscription(String, '/latched_map', lambda m: got.append(m.data),
    QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL, reliability=ReliabilityPolicy.BEST_EFFORT))
node.create_subscription(String, '/latched_map', lambda m: strict.append(m.data), 10)
for _ in range(5):
    rclpy.spin_once(node, timeout_sec=0.05)
print(got, strict)
`);
  expect(out).toEqual(["['map v1'] []"]);
  expect(py.text('log')).toContain("[latch_reader]: New publisher discovered on topic '/latched_map', offering incompatible QoS. "
    + 'No messages will be received from it. Last incompatible policy: RELIABILITY');
});

it('timers follow sim time: paused, running, and re-armed after a reset', async () => {
  py.speed = 0;
  py.setTime(10);
  const running = py.run(`
import rclpy
rclpy.init()
node = rclpy.create_node('ticker')
node.create_timer(0.5, lambda: print('tick', round(node.get_clock().now().nanoseconds / 1e9, 1)))
print('ready')
${SPIN}`);
  await py.waitFor('ready');
  await sleep(700);
  expect(py.text('out')).not.toContain('tick');
  py.speed = 1;
  await py.waitFor(() => py.lines.some((l) => /^tick 10\.[56]$/.test(l.text)));
  py.setTime(1);
  await py.waitFor(() => py.lines.some((l) => /^tick 1\.[56]$/.test(l.text)));
  await py.stop(running);
});

it('Time, Duration and clocks behave like rclpy\'s', async () => {
  py.speed = 0;
  py.setTime(42.25);
  expect(await py.exec(`
import rclpy
from rclpy.clock import Clock, ClockType
from rclpy.duration import Duration
from rclpy.time import Time
t = Time(seconds=1, nanoseconds=500_000_000, clock_type=ClockType.ROS_TIME)
print(t.nanoseconds, t.seconds_nanoseconds(), (t + Duration(seconds=0.5)).nanoseconds, (t - Time(seconds=1, clock_type=ClockType.ROS_TIME)).nanoseconds)
print(t.to_msg())
print(Time.from_msg(t.to_msg()) == t, Duration(seconds=2).to_msg(), Duration.from_msg(Duration(seconds=0.25).to_msg()))
try:
    t < Time(seconds=1)
except TypeError as e:
    print('TypeError:', e)
rclpy.init()
node = rclpy.create_node('clock_user')
now = node.get_clock().now()
print(now.nanoseconds, now.clock_type.name, Clock().clock_type.name)
`)).toEqual([
    '1500000000 (1, 500000000) 2000000000 500000000',
    'builtin_interfaces.msg.Time(sec=1, nanosec=500000000)',
    'True builtin_interfaces.msg.Duration(sec=2, nanosec=0) Duration(nanoseconds=250000000)',
    "TypeError: Can't compare times with different clock types",
    '42250000000 ROS_TIME SYSTEM_TIME',
  ]);
});

it('node loggers publish to /rosout in ROS format; other loggers print to stderr', async () => {
  py.speed = 0;
  py.setTime(42.25);
  await py.exec(`
import rclpy
from rclpy.logging import LoggingSeverity, get_logger
rclpy.init()
node = rclpy.create_node('talker', namespace='robot')
log = node.get_logger()
log.debug('hidden')
log.info('hello')
log.set_level(LoggingSeverity.DEBUG)
log.debug('shown')
for _ in range(3):
    log.warn('once only', once=True)
log.get_child('arm').error('child')
get_logger('plain').info('to stderr')
`);
  const logs = py.lines.filter((l) => l.stream === 'log').map((l) => l.text);
  expect(logs).toEqual([
    '[INFO] [42.250000000] [robot.talker]: hello',
    '[DEBUG] [42.250000000] [robot.talker]: shown',
    '[WARN] [42.250000000] [robot.talker]: once only',
    '[ERROR] [42.250000000] [robot.talker.arm]: child',
  ]);
  expect(py.text('err')).toMatch(/^\[INFO\] \[\d+\.\d{9}\] \[plain\]: to stderr$/m);
});

it('executors: futures, async tasks, and spin_once timeouts', async () => {
  expect(await py.exec(`
import time
import rclpy
from rclpy.executors import SingleThreadedExecutor
from rclpy.task import Future
rclpy.init()
node = rclpy.create_node('exec_test')
ex = SingleThreadedExecutor()
ex.add_node(node)
done = Future()
t1 = node.create_timer(0.2, lambda: done.done() or done.set_result('timer fired'))
ex.spin_until_future_complete(done, timeout_sec=5)
t1.cancel()
print(done.result())

async def job():
    f = Future(executor=ex)
    t2 = node.create_timer(0.1, lambda: f.done() or f.set_result(41))
    value = await f
    t2.cancel()
    return value + 1

task = ex.create_task(job)
ex.spin_until_future_complete(task, timeout_sec=5)
print(task.result())
t0 = time.monotonic()
ex.spin_once(timeout_sec=0.3)
print('waited', round(time.monotonic() - t0, 1))
never = Future()
ex.spin_until_future_complete(never, timeout_sec=0.2)
print('timed out', never.done())
`)).toEqual(['timer fired', '42', 'waited 0.3', 'timed out False']);
});

it('an error in a callback ends spin with the callback\'s line', async () => {
  const result = await py.run(`
import rclpy
rclpy.init()
node = rclpy.create_node('crashy')

def tick():
    raise RuntimeError('broken callback')

node.create_timer(0.05, tick)
rclpy.spin(node)
`);
  expect(result.error).toMatchObject({ type: 'RuntimeError', message: 'broken callback', file: 'main.py', line: 7 });
  expect(result.error!.traceback).toContain('in tick');
});

it('init rules: once per context, nodes need init, and init works as a context manager', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.exceptions import NotInitializedException
try:
    rclpy.create_node('early')
except NotInitializedException as e:
    print('NotInitializedException:', e)
rclpy.init()
try:
    rclpy.init()
except RuntimeError as e:
    print('RuntimeError:', e)
rclpy.shutdown()
print(rclpy.ok())
with rclpy.init():
    print(rclpy.ok())
print(rclpy.ok())
`)).toEqual([
    'NotInitializedException: rclpy.init() has not been called: cannot create node',
    'RuntimeError: Context.init() must only be called once',
    'False',
    'True',
    'False',
  ]);
});

it('a second run starts with a fresh rclpy', async () => {
  await py.exec('import rclpy\nrclpy.init()\nnode = rclpy.create_node("first")\n');
  expect(await py.exec('import rclpy\nprint(rclpy.ok())\nrclpy.init()\nnode = rclpy.create_node("first")\nprint(node.get_name())\n'))
    .toEqual(['False', 'first']);
});

it('rejects the wrong message type and a clash with the topic\'s type', async () => {
  py.graph.createPublisher(py.graph.addNode('typed', '/', 'test'), '/typed', 'std_msgs/msg/Int32');
  expect(await py.exec(`
import rclpy
from std_msgs.msg import String, Int32
rclpy.init()
node = rclpy.create_node('wrong')
pub = node.create_publisher(String, 'words', 10)
try:
    pub.publish(Int32(data=1))
except TypeError as e:
    print('TypeError:', e)
try:
    node.create_publisher(String, '/typed', 10)
except RuntimeError as e:
    print('RuntimeError:', e)
`)).toEqual([
    'TypeError: Expected std_msgs.msg.String, got std_msgs.msg.Int32',
    'RuntimeError: Topic /typed already has type std_msgs/msg/Int32; cannot use std_msgs/msg/String on it',
  ]);
});

it('asks the graph about topics, nodes and counts', async () => {
  const ts = py.graph.addNode('lister', '/', 'test');
  py.graph.createSubscription(ts, '/counted', 'std_msgs/msg/Bool', () => undefined);
  expect(await py.exec(`
import rclpy
from std_msgs.msg import Bool
rclpy.init()
node = rclpy.create_node('asker')
pub = node.create_publisher(Bool, '/counted', 10)
print(('/counted', ['std_msgs/msg/Bool']) in node.get_topic_names_and_types())
print('lister' in node.get_node_names(), ('asker', '/') in node.get_node_names_and_namespaces())
print(node.count_publishers('/counted'), node.count_subscribers('counted'), pub.get_subscription_count())
`)).toEqual(['True', 'True True', '1 1 1']);
});

it('QoS profiles and depths are accepted as on real ROS 2', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.qos import QoSProfile, ReliabilityPolicy, DurabilityPolicy, qos_profile_sensor_data
from std_msgs.msg import Bool
rclpy.init()
node = rclpy.create_node('qos_user')
node.create_publisher(Bool, 'a', QoSProfile(depth=5, reliability=ReliabilityPolicy.BEST_EFFORT, durability=DurabilityPolicy.TRANSIENT_LOCAL))
node.create_subscription(Bool, 'b', lambda m: None, qos_profile_sensor_data)
try:
    node.create_publisher(Bool, 'c', 'ten')
except TypeError as e:
    print('TypeError:', e)
print('ok')
`)).toEqual(['TypeError: Expected a QoSProfile or an int depth, got str', 'ok']);
});
