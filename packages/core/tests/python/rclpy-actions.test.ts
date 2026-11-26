import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadMujocoOnce } from '../../src/engine/mujoco';
import type { Sim } from '../../src/engine/sim';
import { ActionClient, ActionServer, GoalStatus } from '../../src/ros/actions';
import type { GraphNode } from '../../src/ros/graph';
import { simHarness, type PyHarness } from './harness';

let py: PyHarness;
let sim: Sim;
let ts: GraphNode;
let dispose: () => void;
beforeAll(async () => {
  const h = await simHarness(await loadMujocoOnce(), 'lerobot-so101/01-meet-your-tidy-bot');
  ({ py, sim, dispose } = h);
  ts = py.graph.addNode('ts_actions', '/', 'test');
  new ActionServer(py.graph, ts, '/ts_fib', 'example_interfaces/action/Fibonacci', {
    accepted(handle) {
      handle.execute();
      handle.publishFeedback({ sequence: [0, 1] });
      setTimeout(() => handle.succeed({ sequence: [0, 1, 1] }), 100);
    },
  });
  await py.start();
}, 60_000);
afterAll(() => dispose());

const ARM = "['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll']";

const FIB_SERVER = `
import time
import rclpy
from rclpy.action import ActionServer, CancelResponse, GoalResponse
from example_interfaces.action import Fibonacci

rclpy.init()
node = rclpy.create_node('fibonacci_server')

def execute(handle):
    seq = [0, 1]
    for i in range(1, handle.request.order):
        if handle.is_cancel_requested:
            handle.canceled()
            node.get_logger().info('canceled')
            return Fibonacci.Result(sequence=seq)
        seq.append(seq[i] + seq[i - 1])
        handle.publish_feedback(Fibonacci.Feedback(sequence=seq))
        time.sleep(0.05)
    handle.succeed()
    return Fibonacci.Result(sequence=seq)

ActionServer(node, Fibonacci, 'fibonacci', execute,
             goal_callback=lambda goal: GoalResponse.ACCEPT if goal.order <= 20 else GoalResponse.REJECT,
             cancel_callback=lambda handle: CancelResponse.ACCEPT)
print('ready')
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
`;

it('drives the simulated arm with FollowJointTrajectory, with feedback and result', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.action import ActionClient
from builtin_interfaces.msg import Duration
from control_msgs.action import FollowJointTrajectory
from trajectory_msgs.msg import JointTrajectoryPoint

rclpy.init()
node = rclpy.create_node('mover')
client = ActionClient(node, FollowJointTrajectory, '/arm_controller/follow_joint_trajectory')
print('server', client.wait_for_server(timeout_sec=2.0))
goal = FollowJointTrajectory.Goal()
goal.trajectory.joint_names = ${ARM}
goal.trajectory.points = [JointTrajectoryPoint(positions=[0.4, -0.5, 0.8, 0.3, -1.57], time_from_start=Duration(sec=1))]
feedback = []
send = client.send_goal_async(goal, feedback_callback=lambda fb: feedback.append(fb.feedback.actual.positions[0]))
rclpy.spin_until_future_complete(node, send)
handle = send.result()
print('accepted', handle.accepted)
result = handle.get_result_async()
rclpy.spin_until_future_complete(node, result)
print('status', result.result().status, 'error_code', result.result().result.error_code, handle.status)
print('feedback', len(feedback) > 5)
`)).toEqual(['server True', 'accepted True', 'status 4 error_code 0 4', 'feedback True']);
  expect(sim.getJoints().shoulder_pan).toBeCloseTo(0.4, 1);
}, 30_000);

it('cancels a running trajectory', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.action import ActionClient
from rclpy.task import Future
from builtin_interfaces.msg import Duration
from control_msgs.action import FollowJointTrajectory
from trajectory_msgs.msg import JointTrajectoryPoint

rclpy.init()
node = rclpy.create_node('canceller')
client = ActionClient(node, FollowJointTrajectory, '/arm_controller/follow_joint_trajectory')
client.wait_for_server()
goal = FollowJointTrajectory.Goal()
goal.trajectory.joint_names = ${ARM}
goal.trajectory.points = [JointTrajectoryPoint(positions=[-0.4, -0.5, 0.8, 0.3, -1.57], time_from_start=Duration(sec=3))]
send = client.send_goal_async(goal)
rclpy.spin_until_future_complete(node, send)
handle = send.result()
rclpy.spin_until_future_complete(node, Future(), timeout_sec=0.5)
cancel = handle.cancel_goal_async()
rclpy.spin_until_future_complete(node, cancel)
print('canceling', len(cancel.result().goals_canceling))
result = handle.get_result_async()
rclpy.spin_until_future_complete(node, result)
print('status', result.result().status)
`)).toEqual(['canceling 1', 'status 5']);
}, 30_000);

it('serves an action to TypeScript clients: feedback, result and rejection', async () => {
  const running = py.run(FIB_SERVER);
  await py.waitFor('ready');
  const client = new ActionClient(py.graph, ts, '/fibonacci', 'example_interfaces/action/Fibonacci');
  const feedback: number[][] = [];
  const goal = await client.sendGoal({ order: 5 }, (fb) => feedback.push(fb.sequence as number[]));
  expect(goal.accepted).toBe(true);
  const { status, result } = await goal.result();
  expect(status).toBe(GoalStatus.SUCCEEDED);
  expect(result).toEqual({ sequence: [0, 1, 1, 2, 3, 5] });
  expect(feedback.at(-1)).toEqual([0, 1, 1, 2, 3, 5]);
  expect((await client.sendGoal({ order: 50 })).accepted).toBe(false);
  client.destroy();
  await py.stop(running);
}, 30_000);

it('async goal and cancel callbacks are awaited, as rclpy does: accept, reject and cancel', async () => {
  const running = py.run(FIB_SERVER.replace(
    `ActionServer(node, Fibonacci, 'fibonacci', execute,
             goal_callback=lambda goal: GoalResponse.ACCEPT if goal.order <= 20 else GoalResponse.REJECT,
             cancel_callback=lambda handle: CancelResponse.ACCEPT)`,
    `async def on_goal(goal):
    return GoalResponse.ACCEPT if goal.order <= 20 else GoalResponse.REJECT

async def on_cancel(handle):
    return CancelResponse.ACCEPT

ActionServer(node, Fibonacci, 'fibonacci', execute, goal_callback=on_goal, cancel_callback=on_cancel)`,
  ));
  await py.waitFor('ready');
  const client = new ActionClient(py.graph, ts, '/fibonacci', 'example_interfaces/action/Fibonacci');
  const done = await client.sendGoal({ order: 5 });
  expect(done.accepted).toBe(true);
  expect((await done.result()).status).toBe(GoalStatus.SUCCEEDED);
  expect((await client.sendGoal({ order: 50 })).accepted).toBe(false);
  let first!: () => void;
  const gotFeedback = new Promise<void>((r) => { first = r; });
  const long = await client.sendGoal({ order: 20 }, () => first());
  await gotFeedback;
  const cancel = await long.cancel(); // arrives while execute blocks: answered inline
  expect(cancel.return_code).toBe(0);
  expect((await long.result()).status).toBe(GoalStatus.CANCELED);
  client.destroy();
  await py.stop(running);
}, 30_000);

it('a blocking execute callback still sees the cancel', async () => {
  const running = py.run(FIB_SERVER);
  await py.waitFor('ready');
  const client = new ActionClient(py.graph, ts, '/fibonacci', 'example_interfaces/action/Fibonacci');
  let first!: () => void;
  const gotFeedback = new Promise<void>((r) => { first = r; });
  const goal = await client.sendGoal({ order: 20 }, () => first());
  await gotFeedback;
  const cancel = await goal.cancel();
  expect(cancel.return_code).toBe(0);
  expect((cancel.goals_canceling as unknown[]).length).toBe(1);
  const { status, result } = await goal.result();
  expect(status).toBe(GoalStatus.CANCELED);
  expect((result.sequence as number[]).length).toBeLessThan(21);
  await py.waitFor('[fibonacci_server]: canceled');
  // On real ROS 2 a SingleThreadedExecutor would never run the cancel while execute blocks.
  const warnings = py.lines.filter((l) => l.text.startsWith('[WARN]') && l.text.includes('[fibonacci_server]'));
  expect(warnings).toHaveLength(1);
  expect(warnings[0].text).toMatch(/blocks while a cancel arrives: on real ROS 2 .*ReentrantCallbackGroup.*MultiThreadedExecutor/);
  client.destroy();
  await py.stop(running);
}, 30_000);

it('an execute callback that sets no final state aborts, with rclpy\'s warning', async () => {
  const running = py.run(`
import rclpy
from rclpy.action import ActionServer
from example_interfaces.action import Fibonacci
rclpy.init()
node = rclpy.create_node('lazy_server')
ActionServer(node, Fibonacci, 'lazy', lambda handle: Fibonacci.Result())
print('ready')
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
`);
  await py.waitFor('ready');
  const client = new ActionClient(py.graph, ts, '/lazy', 'example_interfaces/action/Fibonacci');
  const goal = await client.sendGoal({ order: 3 });
  expect((await goal.result()).status).toBe(GoalStatus.ABORTED);
  expect(py.text('log')).toMatch(/\[WARN\] .*\[lazy_server\]: Goal state not set, assuming aborted\. Goal ID: [0-9a-f]{32}/);
  client.destroy();
  await py.stop(running);
}, 30_000);

it('an execute callback that returns nothing ends the program, as on real rclpy', async () => {
  const running = py.run(`
import rclpy
from rclpy.action import ActionServer
from example_interfaces.action import Fibonacci
rclpy.init()
node = rclpy.create_node('forgetful_server')
def execute(handle):
    handle.succeed()
ActionServer(node, Fibonacci, 'forgetful', execute)
print('ready')
rclpy.spin(node)
`);
  await py.waitFor('ready');
  const client = new ActionClient(py.graph, ts, '/forgetful', 'example_interfaces/action/Fibonacci');
  await client.sendGoal({ order: 2 });
  const result = await running;
  expect(result.error?.message).toMatch(/must return a \S*Fibonacci\S*Result, got NoneType \(did you forget "return result"\?\)/);
  client.destroy();
}, 30_000);

it('an execute callback that raises aborts the goal, logs the error and keeps the server running', async () => {
  const running = py.run(`
import rclpy
from rclpy.action import ActionServer
from example_interfaces.action import Fibonacci
rclpy.init()
node = rclpy.create_node('fragile_server')
def execute(handle):
    if handle.request.order < 0:
        raise ValueError('order must be >= 0')
    handle.succeed()
    return Fibonacci.Result(sequence=[0, 1])
ActionServer(node, Fibonacci, 'fragile', execute)
print('ready')
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
`);
  await py.waitFor('ready');
  const client = new ActionClient(py.graph, ts, '/fragile', 'example_interfaces/action/Fibonacci');
  const bad = await client.sendGoal({ order: -1 });
  expect((await bad.result()).status).toBe(GoalStatus.ABORTED);
  expect(py.text('log')).toMatch(/\[ERROR\] .*\[fragile_server\]: Error raised in execute callback: order must be >= 0/);
  expect(py.text('err')).toContain('ValueError: order must be >= 0');
  const good = await client.sendGoal({ order: 2 });
  expect((await good.result()).status).toBe(GoalStatus.SUCCEEDED);
  client.destroy();
  const result = await py.stop(running);
  expect(result.error).toBeUndefined();
}, 30_000);

it('send_goal waits for the result and delivers the goal\'s feedback meanwhile', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.action import ActionClient
from example_interfaces.action import Fibonacci
rclpy.init()
node = rclpy.create_node('sync_client')
client = ActionClient(node, Fibonacci, '/ts_fib')
client.wait_for_server()
result = client.send_goal(Fibonacci.Goal(order=2), feedback_callback=lambda fb: print('feedback', list(fb.feedback.sequence)))
print(result.status, result.result.sequence)
`)).toEqual(['feedback [0, 1]', "4 array('i', [0, 1, 1])"]); // int32[] is an array.array, as in rosidl
  const warnings = py.lines.filter((l) => l.text.startsWith('[WARN]') && l.text.includes('[sync_client]'));
  expect(warnings).toHaveLength(1);
  expect(warnings[0].text).toMatch(/send_goal\(\) on \/ts_fib outside a callback, with nothing spinning the node, waits forever on real ROS 2/);
}, 30_000);

it('a Python client and a Python server in one program', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.action import ActionClient, ActionServer
from rclpy.executors import SingleThreadedExecutor
from example_interfaces.action import Fibonacci
rclpy.init()
server = rclpy.create_node('fib_server')

def execute(handle):
    seq = [0, 1]
    for i in range(1, handle.request.order):
        seq.append(seq[i] + seq[i - 1])
        handle.publish_feedback(Fibonacci.Feedback(sequence=seq))
    handle.succeed()
    return Fibonacci.Result(sequence=seq)

ActionServer(server, Fibonacci, 'fib', execute)
caller = rclpy.create_node('fib_caller')
client = ActionClient(caller, Fibonacci, '/fib')
ex = SingleThreadedExecutor()
ex.add_node(server)
ex.add_node(caller)
seen = []
send = client.send_goal_async(Fibonacci.Goal(order=4), feedback_callback=lambda fb: seen.append(len(fb.feedback.sequence)))
ex.spin_until_future_complete(send, timeout_sec=5)
result = send.result().get_result_async()
ex.spin_until_future_complete(result, timeout_sec=5)
for _ in range(5):  # feedback queued with the result may still be waiting, as on real ROS
    ex.spin_once(timeout_sec=0.05)
print(result.result().status, result.result().result.sequence, seen)
`)).toEqual(["4 array('i', [0, 1, 1, 2, 3]) [3, 4, 5]"]);
}, 30_000);

it('rejects a goal of the wrong type', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.action import ActionClient
from example_interfaces.action import Fibonacci
from control_msgs.action import FollowJointTrajectory
rclpy.init()
node = rclpy.create_node('typed_goal')
client = ActionClient(node, FollowJointTrajectory, '/arm_controller/follow_joint_trajectory')
try:
    client.send_goal_async(Fibonacci.Goal())
except TypeError as e:
    print('TypeError:', e)
`)).toEqual(['TypeError: Expected control_msgs.action.FollowJointTrajectory_Goal, got example_interfaces.action.Fibonacci_Goal']);
});

it('a sync send_goal to an action server in the same program returns its result', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.action import ActionClient, ActionServer
from example_interfaces.action import Fibonacci
rclpy.init()
node = rclpy.create_node('self_goal')

def execute(handle):
    seq = [0, 1]
    for i in range(1, handle.request.order):
        seq.append(seq[i] + seq[i - 1])
    handle.succeed()
    return Fibonacci.Result(sequence=seq)

ActionServer(node, Fibonacci, 'fib_local', execute)
client = ActionClient(node, Fibonacci, 'fib_local')
results = []
node.create_timer(0.05, lambda: results.append(client.send_goal(Fibonacci.Goal(order=3))) if not results else None)
while not results:
    rclpy.spin_once(node, timeout_sec=5)
print(results[0].status, list(results[0].result.sequence))
`)).toEqual(['4 [0, 1, 1, 2]']);
}, 30_000);

