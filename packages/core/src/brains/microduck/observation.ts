/**
 * The 61 numbers a Microduck policy observes, built as microduck_rl's infer_policy.py builds them
 * with --new-cmd-obs (and as the runtime's obs.rs lays them out): no noise and no delays.
 *
 *   0..3   gyro, trunk frame, rad/s        34..48  previous raw action
 *   3..6   gravity, trunk frame            48..51  twist: vx, vy, yaw rate
 *   6..20  joint position minus home       51..55  head: neck_pitch, head_pitch, head_yaw, head_roll
 *  20..34  joint velocity                  55..61  body: x, y (always 0), z, roll, pitch, yaw (always 0)
 */
import type { Sim } from '../../engine/sim';
import { GYRO, JOINTS, OBS_LEN, TRUNK } from './constants';

export interface Sensors { gyro: number[]; gravity: number[]; positions: number[]; velocities: number[] }
export interface BodyPose { z: number; roll: number; pitch: number }
export interface Command { twist: [number, number, number]; head: [number, number, number, number]; body: BodyPose }

export const ZERO_COMMAND: Command = { twist: [0, 0, 0], head: [0, 0, 0, 0], body: { z: 0, roll: 0, pitch: 0 } };

/** World "down" (0, 0, -1) in the frame of a body whose orientation is q = (w, x, y, z). */
export function gravityInBody(q: readonly number[]): [number, number, number] {
  const [w, x, y, z] = q;
  return [-2 * (x * z - w * y) + 0, -2 * (y * z + w * x) + 0, -(1 - 2 * (x * x + y * y))];
}

export function readSensors(sim: Sim): Sensors {
  const joints = sim.getJoints();
  const velocities = sim.getJointVelocities();
  return {
    gyro: sim.getSensors()[GYRO],
    gravity: gravityInBody(sim.getBodyPose(TRUNK).quaternion),
    positions: JOINTS.map((j) => joints[j]),
    velocities: JOINTS.map((j) => velocities[j]),
  };
}

export function buildObservation(s: Sensors, home: readonly number[], lastAction: Float32Array, c: Command): Float32Array {
  const obs = new Float32Array(OBS_LEN);
  obs.set(s.gyro, 0);
  obs.set(s.gravity, 3);
  for (let j = 0; j < JOINTS.length; j += 1) {
    obs[6 + j] = s.positions[j] - home[j];
    obs[20 + j] = s.velocities[j];
  }
  obs.set(lastAction, 34);
  obs.set(c.twist, 48);
  obs.set(c.head, 51);
  obs[57] = c.body.z;
  obs[58] = c.body.roll;
  obs[59] = c.body.pitch;
  return obs;
}
