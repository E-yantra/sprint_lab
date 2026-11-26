/**
 * The car pad's model side: find Ackermann cars (two steering servos about the
 * body's vertical axis, two driven rear wheels) and split one steering angle
 * into the two front-wheel angles and the two rear-wheel speed ratios.
 */
import type { Sim } from '../engine/sim';
import { bodyName, frameOf, freeRoots, toLocal } from './pad';

const JNT_HINGE = 3;
const TRN_JOINT = 0;
const BIAS_AFFINE = 1;
const NBIAS = 10;

export interface CarRobot {
  name: string;
  /** Root body id and its free joint's first velocity index. */
  root: number;
  dof: number;
  steer: { left: string; right: string };
  drive: { left: string; right: string };
  /** +1 when a positive steering ctrl turns left / a positive drive ctrl rolls forward. */
  steerSign: number;
  driveSign: number;
  wheelbase: number;
  kingpin: number;
  rearTrack: number;
  maxSteer: number;
  /** Fastest wheel speed both drive actuators allow, in their ctrl units. */
  top: number;
}

/**
 * Ackermann split of a steering angle (rad, positive = left) for a car with this
 * wheelbase, kingpin spacing and rear track: front-wheel angles, rear speed ratios.
 */
export function ackermann(steer: number, wheelbase: number, kingpin: number, rearTrack: number): { left: number; right: number; rearLeft: number; rearRight: number } {
  if (steer === 0) return { left: 0, right: 0, rearLeft: 1, rearRight: 1 };
  const r = wheelbase / Math.tan(Math.abs(steer));
  const inner = Math.atan(wheelbase / (r - kingpin / 2));
  const outer = Math.atan(wheelbase / (r + kingpin / 2));
  const [slow, quick] = [(r - rearTrack / 2) / r, (r + rearTrack / 2) / r];
  return steer > 0 ? { left: inner, right: outer, rearLeft: slow, rearRight: quick } : { left: -outer, right: -inner, rearLeft: quick, rearRight: slow };
}

/** The largest steering angle whose inner wheel stays within the servos' range. */
export function maxCarSteer(car: CarRobot): number {
  return Math.atan(car.wheelbase / (car.wheelbase / Math.tan(car.maxSteer) + car.kingpin / 2));
}

interface Part { name: string; x: number; y: number; sign: number; limit: number }

export function findCars(sim: Sim): CarRobot[] {
  const m = sim.model;
  const roots = freeRoots(sim);
  const parts = new Map<number, { steer: Part[]; drive: Part[] }>();
  for (let i = 0; i < m.nu; i += 1) {
    if (m.actuator_trntype[i] !== TRN_JOINT || m.actuator_biastype[i] !== BIAS_AFFINE) continue;
    const j = m.actuator_trnid[2 * i];
    if (m.jnt_type[j] !== JNT_HINGE) continue;
    const root = m.body_rootid[m.jnt_bodyid[j]];
    if (!roots.has(root)) continue;
    const f = frameOf(sim, root);
    const [x, y] = toLocal(f, sim.data.xanchor.subarray(3 * j, 3 * j + 3));
    const axis = toLocal(f, sim.data.xaxis.subarray(3 * j, 3 * j + 3), true);
    const { name, ctrlMin, ctrlMax } = sim.actuators[i];
    const gear = Math.abs(m.actuator_gear[6 * i] || 1);
    const limit = Math.min(Math.abs(ctrlMin), Math.abs(ctrlMax)) / gear;
    const servo = m.actuator_biasprm[NBIAS * i + 1] !== 0;
    const velocity = !servo && m.actuator_biasprm[NBIAS * i + 2] !== 0;
    const entry = parts.get(root) ?? { steer: [], drive: [] };
    if (servo && Math.abs(axis[2]) > 0.9) entry.steer.push({ name, x, y, sign: Math.sign(axis[2]), limit });
    else if (velocity && Math.abs(axis[1]) > 0.9) entry.drive.push({ name, x, y, sign: Math.sign(axis[1]), limit });
    else continue;
    parts.set(root, entry);
  }
  const cars: CarRobot[] = [];
  for (const [root, { steer, drive }] of parts) {
    if (steer.length !== 2 || drive.length !== 2) continue;
    const [sl, sr] = [...steer].sort((a, b) => b.y - a.y);
    const [dl, dr] = [...drive].sort((a, b) => b.y - a.y);
    cars.push({
      name: bodyName(sim, root), root, dof: roots.get(root)!,
      steer: { left: sl.name, right: sr.name }, drive: { left: dl.name, right: dr.name },
      steerSign: sl.sign, driveSign: dl.sign,
      wheelbase: (sl.x + sr.x) / 2 - (dl.x + dr.x) / 2,
      kingpin: sl.y - sr.y, rearTrack: dl.y - dr.y,
      maxSteer: Math.min(sl.limit, sr.limit), top: Math.min(dl.limit, dr.limit),
    });
  }
  return cars.sort((a, b) => a.name.localeCompare(b.name));
}
