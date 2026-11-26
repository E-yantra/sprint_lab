import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCli } from '../../src/ros/cli/index';
import { type GraphNode, type Message } from '../../src/ros/graph';
import { PyHarness } from './harness';

let py: PyHarness;
let ts: GraphNode;
beforeAll(async () => {
  py = new PyHarness();
  ts = py.graph.addNode('ts_services', '/', 'test');
  py.graph.createService(ts, '/add', 'example_interfaces/srv/AddTwoInts', (req) => ({ sum: Number(req.a) + Number(req.b) }));
  py.graph.createService(ts, '/never', 'std_srvs/srv/Trigger', () => new Promise<Message>(() => undefined));
  await py.start();
}, 60_000);
afterAll(() => py.dispose());

async function ros2(line: string, ms = 5000): Promise<string> {
  const out: string[] = [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  await createCli(py.graph).run(line, { out: (l) => out.push(l), err: (l) => out.push(l) }, ctrl.signal);
  clearTimeout(timer);
  return out.join('\n');
}

const SPIN = `
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
`;

it('calls a service synchronously and asynchronously', async () => {
  expect(await py.exec(`
import rclpy
from example_interfaces.srv import AddTwoInts
rclpy.init()
node = rclpy.create_node('adder_client')
client = node.create_client(AddTwoInts, '/add')
print(client.wait_for_service(timeout_sec=1.0), client.srv_name)
print(client.call(AddTwoInts.Request(a=2, b=3)).sum)
future = client.call_async(AddTwoInts.Request(a=40, b=2))
rclpy.spin_until_future_complete(node, future)
print(future.result())
`)).toEqual(['True /add', '5', 'example_interfaces.srv.AddTwoInts_Response(sum=42)']);
});

it('serves requests from the ros2 terminal', async () => {
  const running = py.run(`
import rclpy
from example_interfaces.srv import AddTwoInts
rclpy.init()
node = rclpy.create_node('adder')

def add(request, response):
    response.sum = request.a + request.b
    node.get_logger().info(f'{request.a} + {request.b} = {response.sum}')
    return response

node.create_service(AddTwoInts, 'add_two_ints', add)
print('ready')
${SPIN}`);
  await py.waitFor('ready');
  const out = await ros2('ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts "{a: 2, b: 3}"');
  expect(out).toContain('example_interfaces.srv.AddTwoInts_Response(sum=5)');
  expect(py.text('log')).toContain('[adder]: 2 + 3 = 5');
  await py.stop(running);
});

it('an async service callback can await before answering', async () => {
  const running = py.run(`
import rclpy
from std_srvs.srv import Trigger
from example_interfaces.srv import AddTwoInts
rclpy.init()
node = rclpy.create_node('relay')
adder = node.create_client(AddTwoInts, '/add')

async def relay(request, response):
    result = await adder.call_async(AddTwoInts.Request(a=20, b=22))
    response.success = True
    response.message = f'sum is {result.sum}'
    return response

node.create_service(Trigger, 'relay', relay)
print('ready')
${SPIN}`);
  await py.waitFor('ready');
  expect(await ros2('ros2 service call /relay std_srvs/srv/Trigger "{}"')).toContain("message='sum is 42'");
  await py.stop(running);
});

it('a callback that forgets to return the response fails the caller and names the mistake', async () => {
  const running = py.run(`
import rclpy
from std_srvs.srv import Trigger
rclpy.init()
node = rclpy.create_node('forgetful')

def answer(request, response):
    response.success = True

node.create_service(Trigger, 'forgetful', answer)
print('ready')
rclpy.spin(node)
`);
  await py.waitFor('ready');
  const client = py.graph.createClient(ts, '/forgetful', 'std_srvs/srv/Trigger');
  await expect(client.call({})).rejects.toThrow(/Service \/forgetful failed/);
  const result = await running;
  expect(result.error).toMatchObject({ type: 'TypeError' });
  expect(result.error!.message).toMatch(/must return a Trigger_Response, got NoneType \(did you forget "return response"\?\)/);
  client.destroy();
});

it('warns once about a sync call that deadlocks on real ROS 2, and still answers', async () => {
  await py.exec(`
import rclpy
from example_interfaces.srv import AddTwoInts
rclpy.init()
node = rclpy.create_node('inside')
client = node.create_client(AddTwoInts, '/add')
sums = []

def tick():
    sums.append(client.call(AddTwoInts.Request(a=1, b=len(sums))).sum)

node.create_timer(0.05, tick)
while len(sums) < 3:
    rclpy.spin_once(node)
print(sums)
`);
  expect(py.text('out')).toBe('[1, 2, 3]');
  const warnings = py.lines.filter((l) => l.text.startsWith('[WARN]'));
  expect(warnings).toHaveLength(1);
  expect(warnings[0].text).toMatch(/\[inside\]: client\.call\(\) on \/add inside a callback would deadlock on real ROS 2/);
  expect(warnings[0].text).toMatch(/call_async\(\).*MultiThreadedExecutor with a ReentrantCallbackGroup/);
});

it('warns once about a sync call outside a callback, which waits forever on real ROS 2 with nothing spinning', async () => {
  await py.exec(`
import rclpy
from example_interfaces.srv import AddTwoInts
rclpy.init()
node = rclpy.create_node('outside')
client = node.create_client(AddTwoInts, '/add')
print(client.call(AddTwoInts.Request(a=2, b=3)).sum, client.call(AddTwoInts.Request(a=4, b=5)).sum)
`);
  expect(py.text('out')).toBe('5 9');
  const warnings = py.lines.filter((l) => l.text.startsWith('[WARN]'));
  expect(warnings).toHaveLength(1);
  expect(warnings[0].text).toMatch(/\[outside\]: client\.call\(\) on \/add outside a callback, with nothing spinning the node, waits forever on real ROS 2/);
  expect(warnings[0].text).toMatch(/call_async\(\) and rclpy\.spin_until_future_complete\(node, future\)/);
});

it('does not warn with a MultiThreadedExecutor and a ReentrantCallbackGroup', async () => {
  await py.exec(`
import rclpy
from rclpy.callback_groups import ReentrantCallbackGroup
from rclpy.executors import MultiThreadedExecutor
from example_interfaces.srv import AddTwoInts
rclpy.init()
node = rclpy.create_node('reentrant')
group = ReentrantCallbackGroup()
client = node.create_client(AddTwoInts, '/add', callback_group=group)
done = []
node.create_timer(0.05, lambda: done.append(client.call(AddTwoInts.Request(a=1, b=1)).sum), callback_group=group)
ex = MultiThreadedExecutor()
ex.add_node(node)
while not done:
    ex.spin_once()
print(done)
`);
  expect(py.text('out')).toBe('[2]');
  expect(py.text('log')).not.toContain('[WARN]');
});

it('wait_for_service times out without a server; call() times out without an answer; missing services fail', async () => {
  expect(await py.exec(`
import time
import rclpy
from std_srvs.srv import Trigger
rclpy.init()
node = rclpy.create_node('impatient')
missing = node.create_client(Trigger, '/nobody')
t0 = time.monotonic()
print(missing.wait_for_service(timeout_sec=0.3), round(time.monotonic() - t0, 1))
slow = node.create_client(Trigger, '/never')
try:
    slow.call(Trigger.Request(), timeout_sec=0.3)
except TimeoutError as e:
    print('TimeoutError:', e)
future = missing.call_async(Trigger.Request())
rclpy.spin_until_future_complete(node, future, timeout_sec=2)
try:
    future.result()
except RuntimeError as e:
    print('RuntimeError:', e)
`)).toEqual(['False 0.3', 'TimeoutError: Timeout waiting for response', 'RuntimeError: Service /nobody is not available']);
});

it('a Python client reaches a Python service in the same program', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.executors import SingleThreadedExecutor
from example_interfaces.srv import AddTwoInts
rclpy.init()
server = rclpy.create_node('py_server')
server.create_service(AddTwoInts, 'times', lambda req, res: (setattr(res, 'sum', req.a * req.b), res)[1])
caller = rclpy.create_node('py_caller')
client = caller.create_client(AddTwoInts, '/times')
ex = SingleThreadedExecutor()
ex.add_node(server)
ex.add_node(caller)
future = client.call_async(AddTwoInts.Request(a=6, b=7))
ex.spin_until_future_complete(future, timeout_sec=5)
print(future.result().sum)
`)).toEqual(['42']);
});

it('rejects a request of the wrong type', async () => {
  expect(await py.exec(`
import rclpy
from std_srvs.srv import Trigger
from example_interfaces.srv import AddTwoInts
rclpy.init()
node = rclpy.create_node('typed_client')
client = node.create_client(AddTwoInts, '/add')
try:
    client.call_async(Trigger.Request())
except TypeError as e:
    print('TypeError:', e)
`)).toEqual(['TypeError: Expected example_interfaces.srv.AddTwoInts_Request, got std_srvs.srv.Trigger_Request']);
});

it('a sync call to a service in the same program answers instead of hanging', async () => {
  expect(await py.exec(`
import rclpy
from example_interfaces.srv import AddTwoInts
rclpy.init()
node = rclpy.create_node('self_caller')
node.create_service(AddTwoInts, 'add_self', lambda req, res: (setattr(res, 'sum', req.a + req.b), res)[1])
client = node.create_client(AddTwoInts, 'add_self')
sums = []
node.create_timer(0.05, lambda: sums.append(client.call(AddTwoInts.Request(a=2, b=3), timeout_sec=5).sum))
while not sums:
    rclpy.spin_once(node)
print(sums)
`)).toEqual(['[5]']);
});

