import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
import { beforeAll, expect, it } from 'vitest';
import { loadBrainPolicies } from '../../../../src/brains/microduck/policies';
import { loadMujocoOnce, type MainModule } from '../../../../src/engine/mujoco';
import { Sim } from '../../../../src/engine/sim';
import { parseExercise } from '../../../../src/exercise/manifest';
import { duckFiles, robotPath } from '../../../helpers';
import { tinyModel } from '../../../onnx-builder';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

const FRONT = 'title: T\nscene: scene.xml\nkeyframe: STAND\nbrain:\n  type: microduck\n  policies:\n    walk: policies/walk.onnx';
const exercise = (walk: Uint8Array | null) => {
  const files = duckFiles();
  if (walk) files.set('policies/walk.onnx', walk);
  return { parsed: parseExercise(`---\n${FRONT}\n---\n`), files, assetUrl: () => undefined };
};
const velstand = () => new Uint8Array(readFileSync(robotPath('microduck-policies/velstand.onnx')));

it('loads the policies an exercise maps, and they fit the scene', async () => {
  const ex = exercise(velstand());
  const loaded = await loadBrainPolicies(ort, ex);
  const sim = Sim.load(mj, ex.files, 'scene.xml');
  expect(loaded.check(sim)).toEqual([]);
  sim.dispose();
  await loaded.release();
});

it('names the line of a policy file the exercise does not have', async () => {
  await expect(loadBrainPolicies(ort, exercise(null)))
    .rejects.toThrow('line 8: brain.policies.walk: policies/walk.onnx is not among the exercise\'s files (map it under files:)');
});

it('names the line and the problem of a policy that fails its checks', async () => {
  await expect(loadBrainPolicies(ort, exercise(tinyModel({ inputs: 10, outputs: 14 }))))
    .rejects.toThrow('line 8: brain.policies.walk: policies/walk.onnx takes 10 numbers in, the brain gives 61');
});

it('refuses a policy whose joints are not the scene\'s actuators in order', async () => {
  const swapped = 'left_hip_roll,left_hip_yaw,left_hip_pitch,left_knee,left_ankle,neck_pitch,head_pitch,head_yaw,head_roll,right_hip_yaw,right_hip_roll,right_hip_pitch,right_knee,right_ankle';
  const ex = exercise(tinyModel({ inputs: 61, outputs: 14, metadata: { joint_names: swapped } }));
  const loaded = await loadBrainPolicies(ort, ex);
  const sim = Sim.load(mj, ex.files, 'scene.xml');
  expect(loaded.check(sim).map((e) => e.message)).toEqual([
    'line 8: brain.policies.walk: policies/walk.onnx drives left_hip_roll, left_hip_yaw, … but the scene\'s servos are left_hip_yaw, left_hip_roll, …',
  ]);
  sim.dispose();
});
