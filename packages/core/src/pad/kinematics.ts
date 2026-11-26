/**
 * The maths behind the manual-control pads, in the robot's own frame
 * (x forward, y left, z up): wheel speeds for a driving direction, a
 * quadcopter's motor mix, and the attitude hold that makes it flyable by hand.
 */

/** A driven wheel: where it sits and which way it spins, in the robot's frame. */
export interface Wheel {
  actuator: string;
  pos: [number, number];
  axis: [number, number, number];
  /** The actuator's gear: ctrl = gear × wheel speed. */
  gear: number;
}

/** What the driver asks for, each in -1..1: forward (+x), strafe left (+y), turn left (counter-clockwise). */
export interface Intent { forward: number; strafe: number; turn: number }

/**
 * Share of a wheel's speed a full turn uses: small robots spun at full wheel
 * speed turn several times a second (HolA: about 7 rad/s), too fast to steer.
 */
export const TURN_SHARE = 0.3;

/**
 * Wheel commands for an intent, with the fastest wheel at most `speed`.
 * A wheel spinning about axis a rolls the robot along a × z; turning moves a
 * wheel at p along z × p, scaled by the wheels' mean distance so a full turn
 * asks TURN_SHARE of what full forward asks of a wheel.
 */
export function wheelSpeeds(wheels: Wheel[], intent: Intent, speed: number): Record<string, number> {
  const reach = wheels.reduce((sum, w) => sum + Math.hypot(w.pos[0], w.pos[1]), 0) / Math.max(1, wheels.length) || 1;
  const omega = (TURN_SHARE * intent.turn) / reach;
  const raw = wheels.map((w) => {
    const dx = w.axis[1];
    const dy = -w.axis[0];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return 0; // spins about the vertical: it cannot drive
    const vx = intent.forward - omega * w.pos[1];
    const vy = intent.strafe + omega * w.pos[0];
    return (dx * vx + dy * vy) / len;
  });
  const peak = Math.max(1, ...raw.map(Math.abs));
  const out: Record<string, number> = {};
  wheels.forEach((w, i) => { out[w.actuator] = (raw[i] / peak) * speed * w.gear + 0; });
  return out;
}

/** A thrust motor: where it pushes from, newtons and yaw torque (N·m) per unit of ctrl, and its top ctrl. */
export interface Thruster {
  actuator: string;
  pos: [number, number];
  force: number;
  yaw: number;
  ctrlMax: number;
}

/** Total thrust (N) and roll, pitch, yaw torques (N·m) in the body frame. */
export type Wrench = [number, number, number, number];

/** Motor ctrls for a wrench (clamped to each motor's range), or null without four independent motors. */
export function mixer(thrusters: Thruster[]): ((wrench: Wrench) => number[]) | null {
  if (thrusters.length !== 4) return null;
  const columns = thrusters.map((t) => [t.force, t.pos[1] * t.force, -t.pos[0] * t.force, t.yaw]);
  const m = [0, 1, 2, 3].map((row) => columns.map((c) => c[row]));
  const inv = invert4(m);
  if (!inv) return null;
  return (wrench) => thrusters.map((t, i) => {
    const u = inv[i].reduce((sum, v, k) => sum + v * wrench[k], 0);
    return Math.min(t.ctrlMax, Math.max(0, u));
  });
}

function invert4(m: number[][]): number[][] | null {
  const a = m.map((row, i) => [...row, ...[0, 1, 2, 3].map((k) => (k === i ? 1 : 0))]);
  const scale = Math.max(...m.flat().map(Math.abs)) || 1;
  for (let col = 0; col < 4; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < 4; r += 1) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (Math.abs(a[pivot][col]) < 1e-9 * scale) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const p = a[col][col];
    for (let k = 0; k < 8; k += 1) a[col][k] /= p;
    for (let r = 0; r < 4; r += 1) {
      if (r === col) continue;
      const f = a[r][col];
      for (let k = 0; k < 8; k += 1) a[r][k] -= f * a[col][k];
    }
  }
  return a.map((row) => row.slice(4));
}

/** Tilt (rad), body rates (rad/s) and climb rate (m/s, world z). */
export interface AttitudeState { roll: number; pitch: number; p: number; q: number; r: number; vz: number }
/** Target tilt (rad), yaw rate (rad/s) and climb rate (m/s). */
export interface QuadTarget { roll: number; pitch: number; yawRate: number; climb: number }

/** Tilt (rad) per m/s of the drone's own speed that braking adds: a held 0.2 rad settles at 2 m/s. */
const KV = 0.1;

/** The target with braking against the drone's horizontal speed (m/s, body frame: forward, left), within ±limit rad. */
export function brake(t: QuadTarget, forward: number, left: number, limit: number): QuadTarget {
  const clamp = (v: number) => Math.max(-limit, Math.min(limit, v));
  return { ...t, pitch: clamp(t.pitch - KV * forward), roll: clamp(t.roll + KV * left) };
}

const G = 9.81;
/** About 1 Hz attitude response, well damped; gentle yaw and climb. */
const KP = 40;
const KD = 11;
const KR = 4;
const KZ = 2.5;

/** The wrench that steers the drone toward the target: PD on tilt, P on yaw rate and climb, weight compensated for tilt. */
export function stabilise(s: AttitudeState, t: QuadTarget, body: { mass: number; inertia: [number, number, number] }): Wrench {
  const [ix, iy, iz] = body.inertia;
  const tilt = Math.max(0.5, Math.cos(s.roll) * Math.cos(s.pitch));
  return [
    (body.mass * (G + KZ * (t.climb - s.vz))) / tilt,
    ix * (KP * (t.roll - s.roll) - KD * s.p) + 0,
    iy * (KP * (t.pitch - s.pitch) - KD * s.q) + 0,
    iz * KR * (t.yawRate - s.r) + 0,
  ];
}
