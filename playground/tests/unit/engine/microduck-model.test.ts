import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { loadMujocoOnce, readName, type MainModule } from '@simlab/core/src/engine/mujoco';
import { Sim } from '@simlab/core/src/engine/sim';
import { duckFiles, playgroundPath } from '@simlab/core/tests/helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

/** The policies' joint order (their ONNX metadata), which is the model's actuator order. */
const JOINTS = [
  'left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle',
  'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll',
  'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle',
];

it('compiles from the files its listing names: 14 position servos in the policies\' order, keyframes, IMU, head camera, timestep 0.005', () => {
  const sim = Sim.load(mj, duckFiles(), 'scene.xml');
  expect(sim.actuators.map((a) => a.name)).toEqual(JOINTS);
  expect(sim.actuators.every((a) => sim.isServo(a.name))).toBe(true);
  const keys = Array.from({ length: sim.model.nkey }, (_, k) => readName(sim.model, sim.model.name_keyadr[k]));
  expect(keys).toEqual(['INIT', 'STAND', 'SIT', 'FOLD']);
  expect(sim.model.opt.timestep).toBe(0.005);
  expect(sim.sensors.map((s) => s.name)).toContain('imu_ang_vel');
  expect(sim.cameras).toContain('head_camera');
  expect(sim.freeBodies).toContain('trunk_base');
  sim.dispose();
});

it('its listing leaves out the Onshape .part files and the meshes robot_allcollisions.xml does not use', () => {
  const dir = playgroundPath('robots/microduck');
  const listed = JSON.parse(readFileSync(`${dir}/assets/files.json`, 'utf8')) as string[];
  expect(listed.some((n) => n.includes('.part'))).toBe(false);
  const used = new Set([...readFileSync(`${dir}/robot_allcollisions.xml`, 'utf8').matchAll(/file="([^"]+)"/g)].map((m) => m[1]));
  expect(new Set(listed.map((n) => n.replace(/\.gz$/, '')))).toEqual(used);
  expect(readdirSync(`${dir}/assets`).filter((n) => n.endsWith('.part')).length).toBe(47);
});

it('in the STAND pose its head camera looks forward, the way the duck faces, with the image upright', () => {
  const sim = Sim.load(mj, duckFiles(), 'scene.xml');
  sim.setKeyframe('STAND');
  sim.reset();
  const c = sim.cameras.indexOf('head_camera');
  const R = Array.from(sim.data.cam_xmat.subarray(9 * c, 9 * c + 9) as Float64Array);
  // Row-major camera-to-world rotation: column 1 is the camera's up, column 2 points backwards (MuJoCo cameras look along -z).
  const forward = [-R[2], -R[5], -R[8]];
  const up = [R[1], R[4], R[7]];
  const trunk = sim.getBodyPose('trunk_base').quaternion;
  const facing = [1 - 2 * (trunk[2] ** 2 + trunk[3] ** 2), 2 * (trunk[1] * trunk[2] + trunk[0] * trunk[3]), 2 * (trunk[1] * trunk[3] - trunk[0] * trunk[2])];
  expect(forward[0] * facing[0] + forward[1] * facing[1] + forward[2] * facing[2]).toBeGreaterThan(0.99);
  expect(up[2]).toBeGreaterThan(0.99);
  sim.dispose();
});
