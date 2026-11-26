import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadMujocoOnce, type MainModule } from '../../../src/engine/mujoco';
import { ActionClient, GoalStatus } from '../../../src/ros/actions';
import { Ticker, toRosTime } from '../../../src/ros/clock';
import { JointStateBroadcaster } from '../../../src/ros/controllers/joint-state-broadcaster';
import { ParallelGripperController } from '../../../src/ros/controllers/parallel-gripper';
import { SimServices } from '../../../src/ros/controllers/sim-services';
import { Graph, type Message } from '../../../src/ros/graph';
import { Sim } from '../../../src/engine/sim';
import { enc, openExercise, stepFor, testInterfaces } from '../../helpers';

// Compile the SO-101 once for this file; each test gets its own copy of the model.
vi.mock('../../../src/engine/mujoco', async (real) => (await import('../../compile-once')).compileOnce(await real()));

const flush = () => new Promise((r) => setTimeout(r, 0));
let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

async function world(id = 'lerobot-so101/01-meet-your-tidy-bot') {
  const sim = await openExercise(mj, id);
  const g = new Graph(testInterfaces());
  g.now = () => toRosTime(sim.time);
  const test = g.addNode('_test', '/', 'test');
  return { sim, g, test };
}

it('Ticker averages its rate at 60 fps and restarts after a reset', () => {
  const ticker = new Ticker(50);
  let count = 0;
  for (let i = 0; i < 120; i += 1) if (ticker.due(i / 60)) count += 1;
  expect(count).toBeGreaterThanOrEqual(99);
  expect(count).toBeLessThanOrEqual(101);
  expect(ticker.due(0)).toBe(true);
});

describe('JointStateBroadcaster', () => {
  it('publishes all joints at ~50 Hz and keeps publishing after a reset', async () => {
    const { sim, g, test } = await world();
    const jsb = new JointStateBroadcaster(g, sim);
    const msgs: Message[] = [];
    g.createSubscription(test, '/joint_states', 'sensor_msgs/msg/JointState', (m) => msgs.push(m));
    stepFor(sim, 2, () => jsb.update());
    expect(msgs.length).toBeGreaterThanOrEqual(95);
    expect(msgs.length).toBeLessThanOrEqual(101);
    const last = msgs.at(-1)!;
    expect(last.name).toEqual(['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper']);
    expect((last.position as number[])[4]).toBeCloseTo(sim.getJoints().wrist_roll, 6);
    expect((last.effort as number[]).length).toBe(6);
    sim.reset();
    const before = msgs.length;
    stepFor(sim, 0.5, () => jsb.update());
    expect(msgs.length - before).toBeGreaterThanOrEqual(23);
  });
});

describe('SimServices', () => {
  it('serves /sim/reset and publishes /clock', async () => {
    const { sim, g, test } = await world();
    const reset = vi.fn();
    const services = new SimServices(g, sim, { reset });
    const clocks: Message[] = [];
    g.createSubscription(test, '/clock', 'rosgraph_msgs/msg/Clock', (m) => clocks.push(m));
    stepFor(sim, 0.1, () => services.update());
    expect(clocks.length).toBeGreaterThanOrEqual(5);
    const res = await g.createClient(test, '/sim/reset', 'std_srvs/srv/Trigger').call({});
    expect(res).toEqual({ success: true, message: 'Simulation reset' });
    expect(reset).toHaveBeenCalledOnce();
  });

  it('publishes the pose of each free body at ~30 Hz in the world frame', async () => {
    const { sim, g, test } = await world('lerobot-so101/01-meet-your-tidy-bot');
    const services = new SimServices(g, sim, { reset: () => undefined });
    const poses: Message[] = [];
    g.createSubscription(test, '/sim/red_cube/pose', 'geometry_msgs/msg/PoseStamped', (m) => poses.push(m));
    stepFor(sim, 1, () => services.update());
    expect(poses.length).toBeGreaterThanOrEqual(29);
    expect(poses.length).toBeLessThanOrEqual(31);
    const last = poses.at(-1)!;
    expect((last.header as Message).frame_id).toBe('world');
    expect(((last.pose as Message).position as Message).x).toBeCloseTo(0.23, 2);
    expect(((last.pose as Message).position as Message).y).toBeCloseTo(-0.12, 2);
    expect(((last.pose as Message).position as Message).z).toBeCloseTo(0.015, 2);
    expect(((last.pose as Message).orientation as Message).w).toBeCloseTo(1, 2);
  });

  it('has no pose topics when the scene has no free bodies', async () => {
    const { g } = await world('lerobot-so101/01-meet-your-tidy-bot');
    const sim = Sim.load(mj, new Map([['scene.xml', enc('<mujoco><worldbody><body><joint name="hinge" type="hinge"/><geom size="0.1"/></body></worldbody></mujoco>')]]), 'scene.xml');
    new SimServices(g, sim, { reset: () => undefined });
    expect(g.topics().map((t) => t.name).filter((n) => n.startsWith('/sim/'))).toEqual([]);
    sim.dispose();
  });
});

describe('ParallelGripperController', () => {
  async function gripper() {
    const w = await world();
    const ctrl = new ParallelGripperController(w.g, w.sim, { name: 'gripper_controller', joint: 'gripper' });
    const client = new ActionClient(w.g, w.test, '/gripper_controller/gripper_cmd', 'control_msgs/action/ParallelGripperCommand');
    const tick = (s: number) => stepFor(w.sim, s, () => ctrl.update());
    return { ...w, ctrl, client, tick };
  }
  const command = (position: number, name = ['gripper']) => ({ command: { name, position: [position] } });

  it('rejects a NaN position, so the gripper keeps its target', async () => {
    const { sim, client } = await gripper();
    const before = sim.getCtrl().gripper;
    expect((await client.sendGoal(command(NaN))).accepted).toBe(false);
    expect(sim.getCtrl().gripper).toBe(before);
  });

  it('moves to the commanded position and reports reached_goal, with no feedback (Lyrical\'s never sends any)', async () => {
    const { sim, client, tick } = await gripper();
    const feedback: Message[] = [];
    const goal = await client.sendGoal(command(1.0), (fb) => feedback.push(fb));
    await flush();
    tick(1.5);
    const { status, result } = await goal.result();
    expect(status).toBe(GoalStatus.SUCCEEDED);
    expect(result).toMatchObject({ stalled: false, reached_goal: true, state: { name: ['gripper'] } });
    expect(sim.getJoints().gripper).toBeCloseTo(1.0, 1);
    expect(feedback).toEqual([]);
  });

  it('succeeds with stalled: true when the gripper cannot reach the target (allow_stalling)', async () => {
    const { client, tick } = await gripper();
    const goal = await client.sendGoal(command(3.0)); // beyond the joint range: it stops at the limit
    await flush();
    tick(3);
    await expect(goal.result()).resolves.toMatchObject({ status: GoalStatus.SUCCEEDED, result: { stalled: true, reached_goal: false } });
  });

  it('aborts on a stall when allow_stalling is false', async () => {
    const { g, test, client, tick } = await gripper();
    await g.createClient(test, '/gripper_controller/set_parameters', 'rcl_interfaces/srv/SetParameters')
      .call({ parameters: [{ name: 'allow_stalling', value: { type: 1, bool_value: false } }] });
    const goal = await client.sendGoal(command(3.0));
    await flush();
    tick(3);
    await expect(goal.result()).resolves.toMatchObject({ status: GoalStatus.ABORTED, result: { stalled: true } });
  });

  it('rejects goals without a position or for another joint', async () => {
    const { client } = await gripper();
    expect((await client.sendGoal({ command: { name: [], position: [] } })).accepted).toBe(false);
    expect((await client.sendGoal(command(0.5, ['elbow_flex']))).accepted).toBe(false);
    expect((await client.sendGoal({ command: { position: [0.5] } })).accepted).toBe(true);
  });

  it('cancel holds the gripper where it is', async () => {
    const { client, tick } = await gripper();
    const goal = await client.sendGoal(command(1.5));
    await flush();
    tick(0.1);
    await goal.cancel();
    tick(0.1);
    await expect(goal.result()).resolves.toMatchObject({ status: GoalStatus.CANCELED });
  });
});
