import { beforeAll, expect, it } from 'vitest';
import { loadMujocoOnce, type MainModule } from '../../../src/engine/mujoco';
import { Sim } from '../../../src/engine/sim';
import { enc } from '../../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

const SCENE = `<mujoco><option timestep="0.01" gravity="0 0 0"/>
  <worldbody><body name="link"><joint name="hinge" type="hinge" axis="0 0 1" damping="0.1"/>
  <geom type="capsule" size="0.02" fromto="0 0 0 0.2 0 0" mass="0.1"/></body></worldbody>
  <actuator><position name="servo" joint="hinge" kp="1"/></actuator></mujoco>`;
const load = () => Sim.load(mj, new Map([['scene.xml', enc(SCENE)]]), 'scene.xml');
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => { resolve = res; });
  return { promise, resolve };
}

it('calls act at every period-th physics step, from the state at that step', async () => {
  const sim = load();
  const seen: Array<[number, number]> = [];
  sim.setControlLoop({ period: 3, act: () => { seen.push([sim.stepCount, sim.time]); } });
  expect(await sim.advanceAsync(0.1, Infinity)).toBe(10);
  expect(seen.map(([n]) => n)).toEqual([0, 3, 6, 9]);
  seen.forEach(([n, t]) => expect(t).toBeCloseTo(n * 0.01, 9));
});

it('does not step physics past a control step until its action settles', async () => {
  const sim = load();
  const d = deferred();
  sim.setControlLoop({ period: 2, act: () => (sim.stepCount === 2 ? d.promise : undefined) });
  const stepping = sim.advanceAsync(0.1, Infinity);
  await Promise.resolve();
  expect(sim.stepCount).toBe(2);
  d.resolve();
  expect(await stepping).toBe(10);
});

it('drops a pending action when the sim is reset or disposed while it is awaited', async () => {
  const sim = load();
  const d = deferred();
  let calls = 0;
  sim.setControlLoop({ period: 1, act: () => { calls += 1; return calls === 1 ? d.promise : undefined; } });
  const stepping = sim.advanceAsync(0.05, Infinity);
  const before = sim.generation;
  sim.reset();
  expect(sim.generation).not.toBe(before);
  d.resolve();
  expect(await stepping).toBe(0);
  expect(sim.stepCount).toBe(0);
  sim.dispose();
  expect(await sim.advanceAsync(0.05, Infinity)).toBe(0);
});

it('pausing while an action is awaited applies it once and steps no further; resuming does not repeat that control step', async () => {
  const sim = load();
  const d = deferred();
  const at: number[] = [];
  sim.setControlLoop({ period: 2, act: () => { at.push(sim.stepCount); return sim.stepCount === 2 ? d.promise : undefined; } });
  const stepping = sim.advanceAsync(0.1, Infinity);
  await Promise.resolve();
  sim.pause();
  d.resolve();
  await stepping;
  expect(sim.stepCount).toBe(2);
  sim.resume();
  await sim.advanceAsync(0.03, Infinity);
  expect(at).toEqual([0, 2, 4]);
});

it('a rejected action detaches the loop, pauses the sim and reports the error', async () => {
  const sim = load();
  const errors: unknown[] = [];
  sim.onControlError((e) => errors.push(e));
  sim.setControlLoop({ period: 1, act: () => Promise.reject(new Error('boom')) });
  await sim.advanceAsync(0.05, Infinity);
  expect((errors[0] as Error).message).toBe('boom');
  expect(sim.paused).toBe(true);
  expect(sim.controlled).toBe(false);
});

it('advance refuses a sim with a control loop; advanceAsync without one steps like advance', async () => {
  const sim = load();
  sim.setControlLoop({ period: 1, act: () => undefined });
  expect(() => sim.advance(0.05)).toThrow('This sim has a control loop: step it with advanceAsync');
  sim.setControlLoop(null);
  expect(await sim.advanceAsync(0.05, Infinity)).toBe(5);
});

it('keeps the wall-clock budget: the backlog is dropped and no control step runs twice', async () => {
  const sim = load();
  const at: number[] = [];
  let clock = 0;
  sim.setControlLoop({ period: 2, act: () => { at.push(sim.stepCount); } });
  const steps = await sim.advanceAsync(0.1, 3, () => (clock += 1));
  expect(steps).toBeLessThan(10);
  await sim.advanceAsync(0.04, Infinity);
  expect(new Set(at).size).toBe(at.length);
});

it('refuses a period that is not a positive whole number of steps', () => {
  expect(() => load().setControlLoop({ period: 2.5, act: () => undefined })).toThrow('period must be a whole number of physics steps (got 2.5)');
});
