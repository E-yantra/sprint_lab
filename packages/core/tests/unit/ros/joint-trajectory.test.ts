import { beforeAll, expect, it, vi } from 'vitest';
import { loadMujocoOnce, type MainModule } from '../../../src/engine/mujoco';
import type { Sim } from '../../../src/engine/sim';
import { ActionClient, GoalStatus } from '../../../src/ros/actions';
import { toRosTime } from '../../../src/ros/clock';
import { JointTrajectoryController, TrajectoryError } from '../../../src/ros/controllers/joint-trajectory';
import { Graph } from '../../../src/ros/graph';
import { FRAME, openExercise, stepFor, testInterfaces } from '../../helpers';

// Compile the SO-101 once for this file; each test gets its own copy of the model.
vi.mock('../../../src/engine/mujoco', async (real) => (await import('../../compile-once')).compileOnce(await real()));

const ARM = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll'];
const flush = () => new Promise((r) => setTimeout(r, 0));
let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

async function setup() {
  const sim = await openExercise(mj, 'lerobot-so101/01-meet-your-tidy-bot');
  const g = new Graph(testInterfaces());
  g.now = () => toRosTime(sim.time);
  const jtc = new JointTrajectoryController(g, sim, { name: 'arm_controller', joints: ARM });
  const test = g.addNode('_test', '/', 'test');
  const client = new ActionClient(g, test, '/arm_controller/follow_joint_trajectory', 'control_msgs/action/FollowJointTrajectory');
  const logs: string[] = [];
  g.createSubscription(test, '/rosout', 'rcl_interfaces/msg/Log', (m) => logs.push(String(m.msg)));
  const tick = (s: number) => stepFor(sim, s, () => jtc.update());
  return { sim, g, jtc, client, logs, tick };
}

/** A one-point trajectory to `target` (other joints stay where they are) reached after `seconds`. */
function trajectoryTo(sim: Sim, target: Record<string, number>, seconds: number) {
  const now = sim.getJoints();
  return {
    joint_names: ARM,
    points: [{
      positions: ARM.map((j) => target[j] ?? now[j]),
      time_from_start: { sec: Math.floor(seconds), nanosec: Math.round((seconds % 1) * 1e9) },
    }],
  };
}

it('follows a trajectory, sends feedback at 20 Hz and succeeds', async () => {
  const { sim, client, tick } = await setup();
  const feedback: unknown[] = [];
  const goal = await client.sendGoal({ trajectory: trajectoryTo(sim, { shoulder_pan: 0.5 }, 1) }, (fb) => feedback.push(fb));
  expect(goal.accepted).toBe(true);
  await flush();
  tick(0.5);
  expect(sim.getJoints().shoulder_pan).toBeGreaterThan(0.1);
  expect(sim.getJoints().shoulder_pan).toBeLessThan(0.45);
  tick(1);
  const { status, result } = await goal.result();
  expect(status).toBe(GoalStatus.SUCCEEDED);
  expect(result).toEqual({ error_code: TrajectoryError.SUCCESSFUL, error_string: '' });
  expect(sim.getJoints().shoulder_pan).toBeCloseTo(0.5, 1);
  expect(feedback.length).toBeGreaterThanOrEqual(18);
  expect(feedback.length).toBeLessThanOrEqual(24);
  expect(feedback[0]).toMatchObject({ joint_names: ARM });
});

it('rejects goals whose joints do not match, and logs why', async () => {
  const { client, logs } = await setup();
  const bad = { joint_names: ARM.slice(0, 4), points: [{ positions: [0, 0, 0, 0], time_from_start: { sec: 1 } }] };
  expect((await client.sendGoal({ trajectory: bad })).accepted).toBe(false);
  expect(logs.at(-1)).toContain("Joints on incoming goal don't match the controller joints.");
});

it('rejects empty trajectories and times that do not increase', async () => {
  const { sim, client } = await setup();
  expect((await client.sendGoal({ trajectory: { joint_names: ARM, points: [] } })).accepted).toBe(false);
  const t = trajectoryTo(sim, {}, 1);
  const twice = { ...t, points: [t.points[0], t.points[0]] };
  expect((await client.sendGoal({ trajectory: twice })).accepted).toBe(false);
});

it('rejects NaN or infinite values in a trajectory, so the arm keeps its pose', async () => {
  const { sim, client, logs, tick } = await setup();
  const before = sim.getJoints();
  expect((await client.sendGoal({ trajectory: trajectoryTo(sim, { elbow_flex: NaN }, 1) })).accepted).toBe(false);
  expect(logs.at(-1)).toContain('Point 0 has a value that is not a finite number: positions[elbow_flex] = NaN.');
  const fast = trajectoryTo(sim, {}, 1);
  const withVelocities = { ...fast, points: [{ ...fast.points[0], velocities: [0, Infinity, 0, 0, 0] }] };
  expect((await client.sendGoal({ trajectory: withVelocities })).accepted).toBe(false);
  expect(logs.at(-1)).toContain('velocities[shoulder_lift] = Infinity');
  tick(0.5);
  const now = sim.getJoints();
  for (const j of ARM) expect(now[j]).toBeCloseTo(before[j], 2);
});

it('rejects what ros2_controllers 6.10 rejects: a moving end, effort values, a trajectory already over', async () => {
  const { sim, client, logs, tick } = await setup();
  tick(2); // sim time 2 s, so a stamp at 0.5 s with a 1 s trajectory ended at 1.5 s
  const base = trajectoryTo(sim, { shoulder_pan: 0.4 }, 1);
  const point = base.points[0];

  const moving = { ...base, points: [{ ...point, velocities: [0, 0.2, 0, 0, 0] }] };
  expect((await client.sendGoal({ trajectory: moving })).accepted).toBe(false);
  expect(logs.at(-1)).toContain('Velocity of last trajectory point of joint shoulder_lift is not zero: 0.200000000000000');

  const effort = { ...base, points: [{ ...point, effort: [0, 0, 0, 0, 0] }] };
  expect((await client.sendGoal({ trajectory: effort })).accepted).toBe(false);
  expect(logs.at(-1)).toContain("Trajectories with effort fields are only supported for controllers using the 'effort' command interface.");

  const late = { ...base, header: { stamp: toRosTime(0.5), frame_id: '' } };
  expect((await client.sendGoal({ trajectory: late })).accepted).toBe(false);
  expect(logs.at(-1)).toContain('Received trajectory with non-zero start time (0.500000) that ends in the past (1.500000)');

  const stopped = { ...base, points: [{ ...point, velocities: [0, 0, 0, 0, 0] }] };
  expect((await client.sendGoal({ trajectory: stopped })).accepted).toBe(true);
});

it('cancel stops the arm where it is', async () => {
  const { sim, client, tick } = await setup();
  const goal = await client.sendGoal({ trajectory: trajectoryTo(sim, { shoulder_pan: 1 }, 2) });
  await flush();
  tick(0.5);
  await goal.cancel();
  tick(0.1);
  await expect(goal.result()).resolves.toMatchObject({ status: GoalStatus.CANCELED });
  const stopped = sim.getJoints().shoulder_pan;
  tick(1);
  expect(Math.abs(sim.getJoints().shoulder_pan - stopped)).toBeLessThan(0.03);
  expect(stopped).toBeLessThan(0.6);
});

it('a new goal preempts the active one, which ends aborted as in ros2_controllers 6.10', async () => {
  const { sim, client, tick } = await setup();
  const first = await client.sendGoal({ trajectory: trajectoryTo(sim, { shoulder_pan: 0.5 }, 2) });
  await flush();
  tick(0.3);
  const second = await client.sendGoal({ trajectory: trajectoryTo(sim, { shoulder_pan: -0.3 }, 1) });
  await flush();
  tick(1.5);
  await expect(first.result()).resolves.toEqual({
    status: GoalStatus.ABORTED, result: { error_code: TrajectoryError.INVALID_GOAL, error_string: 'Current goal preempted by new incoming action.' },
  });
  await expect(second.result()).resolves.toMatchObject({ status: GoalStatus.SUCCEEDED });
  expect(sim.getJoints().shoulder_pan).toBeCloseTo(-0.3, 1);
});

it('pausing the sim pauses the trajectory instead of finishing it', async () => {
  const { sim, jtc, client, tick } = await setup();
  const goal = await client.sendGoal({ trajectory: trajectoryTo(sim, { shoulder_pan: 0.5 }, 1) });
  await flush();
  tick(0.3);
  sim.pause();
  tick(2);
  let finished = false;
  void goal.result().then(() => { finished = true; });
  await flush();
  expect(finished).toBe(false);
  expect(jtc.busy).toBe(true);
  sim.resume();
  tick(1.2);
  await flush();
  expect(finished).toBe(true);
  await expect(goal.result()).resolves.toMatchObject({ status: GoalStatus.SUCCEEDED });
});

it('aborts the active goal when the simulation is reset', async () => {
  const { sim, jtc, client, tick } = await setup();
  const goal = await client.sendGoal({ trajectory: trajectoryTo(sim, { shoulder_pan: 0.5 }, 2) });
  await flush();
  tick(0.3);
  sim.reset();
  jtc.abortAll('Simulation was reset');
  await expect(goal.result()).resolves.toEqual({
    status: GoalStatus.ABORTED, result: { error_code: TrajectoryError.INVALID_GOAL, error_string: 'Simulation was reset' },
  });
  expect(jtc.busy).toBe(false);
});

it('aborts when the path tolerance is violated', async () => {
  const { sim, client, tick } = await setup();
  const goal = await client.sendGoal({
    trajectory: trajectoryTo(sim, { shoulder_pan: 1 }, 0.2),
    path_tolerance: [{ name: 'shoulder_pan', position: 0.001 }],
  });
  await flush();
  tick(0.5);
  await expect(goal.result()).resolves.toMatchObject({
    status: GoalStatus.ABORTED, result: { error_code: TrajectoryError.PATH_TOLERANCE_VIOLATED },
  });
});

it('aborts when the goal tolerance is not met within goal_time_tolerance', async () => {
  const { sim, client, tick } = await setup();
  const goal = await client.sendGoal({
    trajectory: trajectoryTo(sim, { shoulder_pan: 0.4 }, 0.2),
    goal_tolerance: [{ name: 'shoulder_pan', position: 1e-9 }],
    goal_time_tolerance: { sec: 0, nanosec: 300000000 },
  });
  await flush();
  tick(1);
  await expect(goal.result()).resolves.toMatchObject({
    status: GoalStatus.ABORTED, result: { error_code: TrajectoryError.GOAL_TOLERANCE_VIOLATED },
  });
});

it('follows trajectories sent on the joint_trajectory topic', async () => {
  const { sim, g, tick } = await setup();
  g.createPublisher(g.addNode('pub', '/', 'test'), '/arm_controller/joint_trajectory', 'trajectory_msgs/msg/JointTrajectory')
    .publish(trajectoryTo(sim, { wrist_flex: 0.6 }, 0.5));
  tick(1);
  expect(sim.getJoints().wrist_flex).toBeCloseTo(0.6, 1);
});

it('removes its node and endpoints on destroy', async () => {
  const { g, jtc } = await setup();
  jtc.destroy();
  expect(g.nodes().map((n) => n.name)).toEqual(['_test']);
  expect(g.services().filter((s) => s.name.startsWith('/arm_controller') && s.servers.length > 0)).toEqual([]);
});

it('reports SUCCEEDED only once the arm has stopped (stopped_velocity_tolerance)', async () => {
  const { sim, jtc, client } = await setup();
  const now = sim.getJoints();
  const goal = await client.sendGoal({ trajectory: trajectoryTo(sim, { shoulder_pan: 0.5, elbow_flex: now.elbow_flex - 0.6 }, 1) });
  await flush();
  let speeds: number[] = [];
  for (let t = 0; t < 3 && jtc.busy; t += FRAME) {
    sim.advance(FRAME, Infinity);
    jtc.update();
    speeds = ARM.map((j) => Math.abs(sim.getJointVelocities()[j]));
  }
  await expect(goal.result()).resolves.toMatchObject({ status: GoalStatus.SUCCEEDED });
  for (const s of speeds) expect(s).toBeLessThanOrEqual(0.01);
});
