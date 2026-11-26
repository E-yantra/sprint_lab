import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { MicroduckBrain, type DuckTarget } from '../../../../src/brains/microduck/brain';
import { OBSERVATION_NAMES } from '../../../../src/brains/microduck/constants';
import { loadMujocoOnce, type MainModule } from '../../../../src/engine/mujoco';
import { Sim } from '../../../../src/engine/sim';
import { Policy } from '../../../../src/policy/policy';
import { duckFiles, robotPath } from '../../../helpers';

vi.mock('../../../../src/engine/mujoco', async (real) => (await import('../../../compile-once')).compileOnce(await real()));

let mj: MainModule;
const policies: Record<string, Policy> = {};
beforeAll(async () => {
  mj = await loadMujocoOnce();
  const expected = { obs: 61, act: 14, observationNames: OBSERVATION_NAMES };
  for (const [slot, file] of [['walk', 'velstand.onnx'], ['sitstand', 'alpha_sitstand.onnx'], ['ground_pick', 'alpha_ground_pick.onnx']]) {
    policies[slot] = await Policy.load(ort, new Uint8Array(readFileSync(robotPath(`microduck-policies/${file}`))), expected);
  }
}, 60_000);

const STILL: DuckTarget = { twist: [0, 0, 0], head: [0, 0, 0, 0], body: { z: 0, roll: 0, pitch: 0 }, bodyActive: false };

function duck() {
  const sim = Sim.load(mj, duckFiles(), 'scene.xml');
  sim.setKeyframe('STAND');
  sim.reset();
  const brain = new MicroduckBrain(sim, { walk: policies.walk, sitstand: policies.sitstand, ground_pick: policies.ground_pick }, { keyframe: 'STAND' });
  sim.setControlLoop(brain);
  return { sim, brain };
}
async function run(sim: Sim, seconds: number) {
  const end = sim.time + seconds - 1e-9;
  while (sim.time < end) await sim.advanceAsync(0.1, Infinity);
}
const trunk = (sim: Sim) => sim.getBodyPose('trunk_base');
/** Gravity's z in the trunk frame: -1 upright, 0 lying on its side. */
const uprightness = (sim: Sim) => { const [, x, y] = trunk(sim).quaternion; return -(1 - 2 * (x * x + y * y)); };

describe('the Microduck under its own policies (velstand on the XML servos)', () => {
  it('stands upright for 10 s at zero command once Start turns the policy on', async () => {
    const { sim, brain } = duck();
    brain.setTarget(STILL);
    brain.request('start');
    expect(brain.status.mode).toBe('policy');
    await run(sim, 10);
    expect(trunk(sim).position[2]).toBeGreaterThan(0.08);
    expect(uprightness(sim)).toBeLessThan(-0.9);
    sim.dispose();
  }, 120_000);

  // Pollen's own MuJoCo playback (microduck_rl main, infer_policy.py, the same XML servos) walks velstand
  // 0.98 m forward in 10 s at 0.3 m/s; with the runtime's command smoothing this port walks 0.90 m.
  it('walks forward more than 0.8 m in 10 s at 0.3 m/s, as Pollen\'s own playback does, and stays upright', async () => {
    const { sim, brain } = duck();
    brain.request('start');
    brain.setTarget({ ...STILL, twist: [0.3, 0, 0] });
    const x0 = trunk(sim).position[0];
    await run(sim, 10);
    expect(trunk(sim).position[0] - x0).toBeGreaterThan(0.8);
    expect(uprightness(sim)).toBeLessThan(-0.9);
    sim.dispose();
  }, 120_000);

  it('sits on A and stands back up on A', async () => {
    const { sim, brain } = duck();
    brain.setTarget(STILL);
    brain.request('start');
    await run(sim, 1);
    brain.request('sit');
    await run(sim, 4);
    expect(Math.abs(trunk(sim).position[2] - 0.07)).toBeLessThan(0.02);
    brain.request('sit');
    await run(sim, 4);
    expect(trunk(sim).position[2]).toBeGreaterThan(0.08);
    expect(brain.status.driving).toBe('walk');
    sim.dispose();
  }, 120_000);

  it('does one ground pick on B and walks again upright', async () => {
    const { sim, brain } = duck();
    brain.setTarget(STILL);
    brain.request('start');
    await run(sim, 1);
    brain.request('ground_pick');
    await run(sim, 3.5);
    expect(brain.status.driving).toBe('walk');
    expect(uprightness(sim)).toBeLessThan(-0.9);
    sim.dispose();
  }, 120_000);

  it('gives the same trajectory twice', async () => {
    const qpos = async () => {
      const { sim, brain } = duck();
      brain.request('start');
      brain.setTarget({ ...STILL, twist: [0.2, 0, 0.3] });
      await run(sim, 5);
      const q = Array.from(sim.data.qpos as Float64Array);
      sim.dispose();
      return q;
    };
    expect(await qpos()).toEqual(await qpos());
  }, 120_000);
});

describe('power states and requests', () => {
  it('opens in home, holding the duck standing at the keyframe for 3 s', async () => {
    const { sim, brain } = duck();
    expect(brain.status.mode).toBe('home');
    await run(sim, 3);
    expect(trunk(sim).position[2]).toBeGreaterThan(0.08);
    sim.dispose();
  }, 60_000);

  it('A and B with the policy off say so and move nothing', async () => {
    const { sim, brain } = duck();
    brain.request('sit');
    expect(brain.status.message).toBe('The policy is off: press Start to run it.');
    brain.request('ground_pick');
    expect(brain.status.message).toBe('The policy is off: press Start to run it.');
    expect(brain.status.driving).toBeNull();
    sim.dispose();
  });

  it('Restart in the middle of a sit forgets it: home at the keyframe', async () => {
    const { sim, brain } = duck();
    brain.request('start');
    await run(sim, 0.5);
    brain.request('sit');
    await run(sim, 1);
    sim.reset();
    brain.reset();
    expect(brain.status.mode).toBe('home');
    brain.request('start');
    await run(sim, 0.1);
    expect(brain.status.driving).toBe('walk');
    sim.dispose();
  }, 60_000);

  it('turning the policy off while seated holds the seat; the next Start hands it back to the sitstand network', async () => {
    const { sim, brain } = duck();
    brain.setTarget(STILL);
    brain.request('start');
    await run(sim, 1);
    brain.request('sit');
    await run(sim, 3);
    const seated = trunk(sim).position[2];
    brain.request('start');
    expect(brain.status.mode).toBe('home');
    await run(sim, 3);
    expect(Math.abs(trunk(sim).position[2] - seated)).toBeLessThan(0.01);
    brain.request('start');
    await run(sim, 0.1);
    expect(brain.status.driving).toBe('sit');
    sim.dispose();
  }, 60_000);

  it('a policy that gives a non-finite action is turned off and reported', async () => {
    const sim = Sim.load(mj, duckFiles(), 'scene.xml');
    sim.setKeyframe('STAND');
    sim.reset();
    const brain = new MicroduckBrain(sim, { walk: { run: async () => new Float32Array(14).fill(Number.NaN) } }, { keyframe: 'STAND' });
    sim.setControlLoop(brain);
    brain.request('start');
    await run(sim, 0.1);
    expect(brain.status.mode).toBe('home');
    expect(brain.status.message).toBe('The walk policy gave a non-finite action. The policy is off.');
    sim.dispose();
  });

  it('without policies (the runtime could not start) it stays in home, holding the duck, and Start says why', async () => {
    const sim = Sim.load(mj, duckFiles(), 'scene.xml');
    sim.setKeyframe('STAND');
    sim.reset();
    const brain = new MicroduckBrain(sim, null, { keyframe: 'STAND', unavailable: 'The policy runtime could not start.' });
    sim.setControlLoop(brain);
    brain.request('start');
    expect(brain.status.mode).toBe('home');
    expect(brain.status.message).toBe('The policy runtime could not start.');
    await run(sim, 1);
    expect(trunk(sim).position[2]).toBeGreaterThan(0.08);
    sim.dispose();
  });

  it('refuses a scene whose timestep does not divide the 0.02 s control step', () => {
    const files = duckFiles();
    files.set('scene.xml', new TextEncoder().encode('<mujoco><option timestep="0.003"/><include file="microduck_scene.xml"/></mujoco>'));
    const sim = Sim.load(mj, files, 'scene.xml');
    expect(() => new MicroduckBrain(sim, { walk: policies.walk }, { keyframe: 'STAND' }))
      .toThrow('The Microduck policies run every 0.02 s: the scene\'s timestep must divide it (it is 0.003 s)');
    sim.dispose();
  });
});
