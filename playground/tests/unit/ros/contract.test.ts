import { readFileSync } from 'node:fs';
import { beforeAll, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { loadMujocoOnce, type MainModule } from '@simlab/core/src/engine/mujoco';
import { Sim } from '@simlab/core/src/engine/sim';
import { controllerLayout } from '@simlab/core/src/ros/config';
import { Graph } from '@simlab/core/src/ros/graph';
import { isHidden } from '@simlab/core/src/ros/names';
import { PARAM_SERVICES } from '@simlab/core/src/ros/params';
import { attachSimRos } from '@simlab/core/src/ros/sim-ros';
import { enc, openExercise, playgroundPath, stepFor, testInterfaces } from '@simlab/core/tests/helpers';

// Compile the SO-101 once for this file; each test gets its own copy of the model.
vi.mock('@simlab/core/src/engine/mujoco', async (real) => (await import('@simlab/core/tests/compile-once')).compileOnce(await real()));

type Table = Record<string, { type: string; exercises?: string[] }>;
const contract = parse(readFileSync(playgroundPath('docs/ros-interfaces.yaml'), 'utf8')) as { topics: Table; services: Table; actions: Table };

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

/** What a participant sees: visible topics, services without parameter services, and actions. */
function surface(g: Graph) {
  const topics = Object.fromEntries(g.topics().filter((t) => !isHidden(t.name)).map((t) => [t.name, t.types[0]]));
  const services = Object.fromEntries(g.services()
    .filter((s) => !isHidden(s.name) && !PARAM_SERVICES.some((p) => s.name.endsWith(`/${p}`)))
    .map((s) => [s.name, s.types[0]]));
  const actions = Object.fromEntries(g.services()
    .filter((s) => s.name.endsWith('/_action/send_goal'))
    .map((s) => [s.name.slice(0, -'/_action/send_goal'.length), s.types[0].replace(/_SendGoal$/, '')]));
  return { topics, services, actions };
}

const expected = (table: Table, id: string) =>
  Object.fromEntries(Object.entries(table).filter(([, v]) => !v.exercises || v.exercises.includes(id)).map(([k, v]) => [k, v.type]));

const SESSIONS = [
  'lerobot-so101/01-meet-your-tidy-bot', 'lerobot-so101/02-helping-hand', 'lerobot-so101/03-where-is-my-hand',
  'lerobot-so101/04-reach-for-the-red-block', 'lerobot-so101/05-the-chatterbox', 'lerobot-so101/06-first-toy-in-the-box',
  'lerobot-so101/07-ask-the-bot', 'lerobot-so101/08-bedtime-cleanup', 'lerobot-so101/09-room-inspection',
];

it.each(SESSIONS)('%s exposes exactly the interface contract', async (id) => {
  const sim = await openExercise(mj, id);
  const g = new Graph(testInterfaces());
  const ros = attachSimRos(g, sim, controllerLayout(sim), { reset: () => sim.reset() });
  expect(surface(g)).toEqual({
    topics: expected(contract.topics, id), services: expected(contract.services, id), actions: expected(contract.actions, id),
  });
  stepFor(sim, 0.1, () => ros.tick());
  ros.dispose();
  expect(g.nodes()).toEqual([]);
  sim.dispose();
});

it('derives the SO-101 layout without front matter, and honours an explicit one', async () => {
  const sim = await openExercise(mj, 'lerobot-so101/01-meet-your-tidy-bot');
  expect(controllerLayout(sim)).toEqual([
    { name: 'arm_controller', kind: 'trajectory', joints: ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll'] },
    { name: 'gripper_controller', kind: 'gripper', joint: 'gripper' },
  ]);
  expect(controllerLayout(sim, { controllers: { wrist: { kind: 'trajectory', joints: ['wrist_roll'] } } }))
    .toEqual([{ name: 'wrist', kind: 'trajectory', joints: ['wrist_roll'] }]);
  sim.dispose();
});

it('gives other scenes one arm_controller over their servos, and none without servos', () => {
  const scene = (actuators: string) => Sim.load(mj, new Map([['scene.xml', enc(`<mujoco><worldbody><body>
    <joint name="hinge" type="hinge"/><geom size="0.1"/></body></worldbody><actuator>${actuators}</actuator></mujoco>`)]]), 'scene.xml');
  expect(controllerLayout(scene('<position name="p" joint="hinge" kp="1"/>')))
    .toEqual([{ name: 'arm_controller', kind: 'trajectory', joints: ['hinge'] }]);
  expect(controllerLayout(scene('<motor name="m" joint="hinge"/>'))).toEqual([]);
});

it('the /sim/reset service runs the reset hook, and the hook can abort goals', async () => {
  const sim = await openExercise(mj, 'lerobot-so101/01-meet-your-tidy-bot');
  const g = new Graph(testInterfaces());
  let resets = 0;
  const ros = attachSimRos(g, sim, controllerLayout(sim), {
    reset: () => {
      resets += 1;
      ros.abortAll('Simulation was reset');
    },
  });
  await g.createClient(g.addNode('_t', '/', 'test'), '/sim/reset', 'std_srvs/srv/Trigger').call({});
  expect(resets).toBe(1);
  ros.dispose();
  sim.dispose();
});

it('a failed attach removes what it built, so the next attach still works', async () => {
  const sim = await openExercise(mj, 'lerobot-so101/01-meet-your-tidy-bot');
  const g = new Graph(testInterfaces());
  const clash = { controllers: { joint_state_broadcaster: { kind: 'trajectory' as const, joints: ['wrist_roll'] } } };
  expect(() => attachSimRos(g, sim, controllerLayout(sim, clash), { reset: () => undefined })).toThrow();
  expect(g.nodes()).toEqual([]);
  const ros = attachSimRos(g, sim, controllerLayout(sim), { reset: () => undefined });
  expect(g.nodes().map((n) => n.name).sort()).toEqual(['arm_controller', 'gripper_controller', 'joint_state_broadcaster', 'simulator']);
  ros.dispose();
  sim.dispose();
});
