import { beforeAll, expect, it } from 'vitest';
import { JOINTS, OBS_LEN } from '../../../../src/brains/microduck/constants';
import { buildObservation, gravityInBody, readSensors, ZERO_COMMAND } from '../../../../src/brains/microduck/observation';
import { loadMujocoOnce, type MainModule } from '../../../../src/engine/mujoco';
import { Sim } from '../../../../src/engine/sim';
import { duckFiles } from '../../../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

it('lays the 61 numbers out as obs.rs documents: gyro, gravity, joints, velocities, last action, twist, head, body', () => {
  const s = { gyro: [1, 2, 3], gravity: [4, 5, 6], positions: JOINTS.map((_, i) => 10 + i), velocities: JOINTS.map((_, i) => 30 + i) };
  const home = JOINTS.map((_, i) => i);
  const last = Float32Array.from(JOINTS, (_, i) => 50 + i);
  const obs = buildObservation(s, home, last, { twist: [0.1, 0.2, 0.3], head: [0.4, 0.5, 0.6, 0.7], body: { z: 0.01, roll: 0.02, pitch: 0.03 } });
  expect(obs.length).toBe(OBS_LEN);
  expect(Array.from(obs.slice(0, 6))).toEqual([1, 2, 3, 4, 5, 6]);
  expect(Array.from(obs.slice(6, 20))).toEqual(JOINTS.map(() => 10));
  expect(Array.from(obs.slice(20, 34))).toEqual(JOINTS.map((_, i) => 30 + i));
  expect(Array.from(obs.slice(34, 48))).toEqual(JOINTS.map((_, i) => 50 + i));
  expect(Array.from(obs.slice(48, 61))).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0, 0, 0.01, 0.02, 0.03, 0].map(Math.fround));
});

it('gravity in the trunk frame is (0, 0, -1) upright and +x when pitched 90° nose-down about y', () => {
  expect(gravityInBody([1, 0, 0, 0])).toEqual([0, 0, -1]);
  const [x, y, z] = gravityInBody([Math.SQRT1_2, 0, Math.SQRT1_2, 0]);
  expect(x).toBeCloseTo(1, 12);
  expect(y).toBeCloseTo(0, 12);
  expect(z).toBeCloseTo(0, 12);
});

it('at the STAND keyframe the joint block is zero and gravity points straight down', () => {
  const sim = Sim.load(mj, duckFiles(), 'scene.xml');
  sim.setKeyframe('STAND');
  sim.reset();
  const home = JOINTS.map((j) => sim.keyframeCtrl('STAND')[j]);
  const obs = buildObservation(readSensors(sim), home, new Float32Array(14), ZERO_COMMAND);
  for (const v of obs.slice(6, 20)) expect(Math.abs(v)).toBeLessThan(1e-6);
  expect(obs[3]).toBeCloseTo(0, 6);
  expect(obs[4]).toBeCloseTo(0, 6);
  expect(obs[5]).toBeCloseTo(-1, 6);
  sim.dispose();
});
