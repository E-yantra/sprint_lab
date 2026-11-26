import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
import { expect, it } from 'vitest';
import { Policy, PolicyError, PolicyRuntimeError, type Ort } from '../../../src/policy/policy';
import { robotPath } from '../../helpers';
import { tinyModel } from '../../onnx-builder';

const DUCK = { obs: 61, act: 14, observationNames: ['base_ang_vel', 'projected_gravity', 'joint_pos', 'joint_vel', 'actions', 'command', 'head_command', 'body_command'] };
const official = (name: string) => new Uint8Array(readFileSync(robotPath(`microduck-policies/${name}`)));
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
}

it('runs the official walking policy: a fixed input gives the recorded action exactly', async () => {
  const policy = await Policy.load(ort, official('alpha_walking.onnx'), DUCK);
  const r = lcg(42);
  const action = await policy.run(new Float32Array(61).map(() => r() * 0.5));
  expect(Array.from(action.slice(0, 4))).toEqual([-0.1324082612991333, 0.3309301435947418, 0.3376831114292145, 0.09266912937164307]);
  await policy.release();
});

it.each(['alpha_walking.onnx', 'velstand.onnx', 'alpha_sitstand.onnx', 'alpha_ground_pick.onnx', 'alpha_stand.onnx'])(
  '%s passes the checks and names the 14 joints in the model\'s actuator order', async (name) => {
    const policy = await Policy.load(ort, official(name), DUCK);
    expect(policy.jointNames).toEqual([
      'left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle', 'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll',
      'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle',
    ]);
    expect(policy.defaultJointPos?.[2]).toBeCloseTo(-0.458, 3);
    await policy.release();
  });

it('refuses a policy with the wrong number of inputs or outputs', async () => {
  await expect(Policy.load(ort, tinyModel({ inputs: 10, outputs: 14 }), DUCK)).rejects.toThrow('takes 10 numbers in, the brain gives 61');
  await expect(Policy.load(ort, tinyModel({ inputs: 61, outputs: 12 }), DUCK)).rejects.toThrow('gives 12 actions, the robot has 14 joints');
});

it('refuses a policy trained on another observation layout', async () => {
  await expect(Policy.load(ort, tinyModel({ inputs: 61, outputs: 14, metadata: { observation_names: 'base_ang_vel,joint_pos' } }), DUCK))
    .rejects.toThrow('observes base_ang_vel,joint_pos, not base_ang_vel,projected_gravity,');
});

it('refuses a policy whose actions are non-finite, or the same whatever it observes', async () => {
  await expect(Policy.load(ort, tinyModel({ inputs: 61, outputs: 14, divideByZero: true }), DUCK)).rejects.toThrow('gives non-finite actions on test inputs');
  await expect(Policy.load(ort, tinyModel({ inputs: 61, outputs: 14, weights: 'zeros' }), DUCK)).rejects.toThrow('gives the same actions whatever it observes');
});

it('refuses bytes that are not ONNX', async () => {
  await expect(Policy.load(ort, new TextEncoder().encode('hello'), DUCK)).rejects.toThrow('is not an ONNX model');
});

it('accepts a small well-formed policy and gives obs · W', async () => {
  const policy = await Policy.load(ort, tinyModel({ inputs: 61, outputs: 14 }), DUCK);
  const obs = new Float32Array(61);
  obs[0] = 2;
  expect((await policy.run(obs))[0]).toBeCloseTo(2, 6);
  expect(policy.jointNames).toBeNull();
});

it('tells a runtime that cannot start (wasm not downloaded) apart from a bad policy file', async () => {
  const broken = { InferenceSession: { create: () => Promise.reject(new Error('no available backend found. ERR: [wasm] RuntimeError: Aborted(both async and sync fetching of the wasm failed)')) } } as unknown as Ort;
  const err = await Policy.load(broken, tinyModel({ inputs: 61, outputs: 14 }), DUCK).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(PolicyRuntimeError);
  expect(err).not.toBeInstanceOf(PolicyError);
  expect((err as Error).message).toMatch(/^The policy runtime \(onnxruntime-web\) could not start: no available backend found/);
});
