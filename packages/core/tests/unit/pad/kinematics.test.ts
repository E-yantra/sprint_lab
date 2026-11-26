import { describe, expect, it } from 'vitest';
import { brake, mixer, stabilise, TURN_SHARE, wheelSpeeds, type Thruster, type Wheel } from '../../../src/pad/kinematics';

const NONE = { forward: 0, strafe: 0, turn: 0 };

describe('wheelSpeeds', () => {
  // PacBot: wheels on the y axis, both spinning about +y.
  const drive: Wheel[] = [
    { actuator: 'left', pos: [0, 0.055], axis: [0, 1, 0], gear: 1 },
    { actuator: 'right', pos: [0, -0.055], axis: [0, 1, 0], gear: 1 },
  ];

  it('drives both wheels forward at the set speed', () => {
    expect(wheelSpeeds(drive, { ...NONE, forward: 1 }, 10)).toEqual({ left: 10, right: 10 });
    expect(wheelSpeeds(drive, { ...NONE, forward: -0.5 }, 10)).toEqual({ left: -5, right: -5 });
  });

  it('turns left (counter-clockwise) with the left wheel back and the right one forward, gently', () => {
    const s = wheelSpeeds(drive, { ...NONE, turn: 1 }, 10);
    expect(s.left).toBeCloseTo(-10 * TURN_SHARE);
    expect(s.right).toBeCloseTo(10 * TURN_SHARE);
    expect(TURN_SHARE).toBeLessThan(0.5); // a small robot spun at full wheel speed turns several times a second
  });

  it('never asks a wheel for more than the set speed when inputs combine', () => {
    const s = wheelSpeeds(drive, { ...NONE, forward: 1, turn: 1 }, 10);
    expect(Math.max(Math.abs(s.left), Math.abs(s.right))).toBeLessThanOrEqual(10);
    expect(s.right).toBeGreaterThan(s.left);
  });

  it('stops every wheel for no input', () => {
    expect(wheelSpeeds(drive, NONE, 10)).toEqual({ left: 0, right: 0 });
  });

  it('follows a negative gear', () => {
    const flipped = [{ ...drive[0], gear: -1 }, drive[1]];
    expect(wheelSpeeds(flipped, { ...NONE, forward: 1 }, 10)).toEqual({ left: -10, right: 10 });
  });

  // HolA: three omni wheels 120° apart, each spinning about its outward radius.
  const at = (deg: number): Wheel => {
    const a = (deg * Math.PI) / 180;
    return { actuator: `w${deg}`, pos: [0.05 * Math.cos(a), 0.05 * Math.sin(a)], axis: [Math.cos(a), Math.sin(a), 0], gear: 1 };
  };
  const omni = [at(90), at(210), at(330)];
  /** Body velocity (vx, vy, ω·R) the wheel speeds produce, by least squares on the rolling directions. */
  const motion = (s: Record<string, number>) => {
    let vx = 0;
    let vy = 0;
    let spin = 0;
    for (const w of omni) {
      const d = [w.axis[1], -w.axis[0]];
      vx += d[0] * s[w.actuator];
      vy += d[1] * s[w.actuator];
      spin += (-w.pos[1] * d[0] + w.pos[0] * d[1]) / 0.05 * s[w.actuator];
    }
    return { vx, vy, spin };
  };

  it('moves an omni robot forward, sideways and round on the spot', () => {
    const fwd = motion(wheelSpeeds(omni, { ...NONE, forward: 1 }, 10));
    expect(fwd.vx).toBeGreaterThan(5);
    expect(Math.abs(fwd.vy)).toBeLessThan(1e-9);
    expect(Math.abs(fwd.spin)).toBeLessThan(1e-9);
    const left = motion(wheelSpeeds(omni, { ...NONE, strafe: 1 }, 10));
    expect(left.vy).toBeGreaterThan(5);
    expect(Math.abs(left.vx)).toBeLessThan(1e-9);
    // A wheel's positive spin pushes the robot clockwise here (axis pointing outward), so turning left is all negative.
    const spin = wheelSpeeds(omni, { ...NONE, turn: 1 }, 10);
    expect(Object.values(spin).every((v) => Math.abs(v + 10 * TURN_SHARE) < 1e-9)).toBe(true);
  });
});

describe('mixer', () => {
  // A quad like Khojo's: motors on the diagonals, yaw torque ±0.016 per newton.
  const quad: Thruster[] = [
    { actuator: 'm1', pos: [0.19, -0.19], force: 1, yaw: -0.016, ctrlMax: 5.47 },
    { actuator: 'm2', pos: [-0.19, 0.19], force: 1, yaw: -0.016, ctrlMax: 5.47 },
    { actuator: 'm3', pos: [0.19, 0.19], force: 1, yaw: 0.016, ctrlMax: 5.47 },
    { actuator: 'm4', pos: [-0.19, -0.19], force: 1, yaw: 0.016, ctrlMax: 5.47 },
  ];
  const mix = mixer(quad)!;

  it('shares a pure lift equally', () => {
    expect(mix([1.5 * 9.81, 0, 0, 0]).map((u) => Math.round(u * 1000) / 1000)).toEqual([3.679, 3.679, 3.679, 3.679]);
  });

  it('rolls right (positive x torque) by lifting the left side (y > 0)', () => {
    const u = mix([10, 0.2, 0, 0]);
    expect(u[1] + u[2]).toBeGreaterThan(u[0] + u[3]); // m2 and m3 are on the left
  });

  it('pitches nose down (positive y torque) by lifting the back (x < 0)', () => {
    const u = mix([10, 0, 0.2, 0]);
    expect(u[1] + u[3]).toBeGreaterThan(u[0] + u[2]);
  });

  it('yaws with the motors whose drag torque points that way', () => {
    const u = mix([10, 0, 0, 0.02]);
    expect(u[2] + u[3]).toBeGreaterThan(u[0] + u[1]);
  });

  it('keeps every motor inside its range', () => {
    expect(mix([100, 5, 0, 0]).every((u) => u >= 0 && u <= 5.47)).toBe(true);
  });

  it('is unavailable without four independent motors', () => {
    expect(mixer(quad.slice(0, 3))).toBeNull();
    expect(mixer([quad[0], quad[0], quad[0], quad[0]])).toBeNull();
  });
});

describe('brake', () => {
  const ask = { roll: 0, pitch: 0, yawRate: 0, climb: 0 };

  it('tilts against the drone\'s own motion, so it stops when the keys are let go', () => {
    const t = brake(ask, 1, 0, 0.4);
    expect(t.pitch).toBeLessThan(0); // moving forward: nose up
    expect(brake(ask, 0, 1, 0.4).roll).toBeGreaterThan(0); // drifting left: tilt the thrust right
  });

  it('settles at a top speed while a key is held, and never tilts past the limit', () => {
    const held = { ...ask, pitch: 0.2 };
    expect(brake(held, 2, 0, 0.4).pitch).toBeCloseTo(0); // 0.2 rad of tilt balances 2 m/s
    expect(brake(ask, 100, 0, 0.4).pitch).toBeCloseTo(-0.4);
  });
});

describe('stabilise', () => {
  const body = { mass: 1.5, inertia: [0.035, 0.07, 0.098] as [number, number, number] };
  const level = { roll: 0, pitch: 0, p: 0, q: 0, r: 0, vz: 0 };
  const hold = { roll: 0, pitch: 0, yawRate: 0, climb: 0 };

  it('holds a level, still drone with its weight and no torque', () => {
    const [t, tx, ty, tz] = stabilise(level, hold, body);
    expect(t).toBeCloseTo(1.5 * 9.81);
    expect([tx, ty, tz]).toEqual([0, 0, 0]);
  });

  it('rolls back toward level', () => {
    expect(stabilise({ ...level, roll: 0.2 }, hold, body)[1]).toBeLessThan(0);
  });

  it('tilts toward the target and climbs when asked', () => {
    const [t, , ty] = stabilise(level, { ...hold, pitch: 0.3, climb: 1 }, body);
    expect(ty).toBeGreaterThan(0);
    expect(t).toBeGreaterThan(1.5 * 9.81);
  });

  it('damps a spin toward the target yaw rate', () => {
    expect(stabilise({ ...level, r: 1 }, hold, body)[3]).toBeLessThan(0);
  });
});
