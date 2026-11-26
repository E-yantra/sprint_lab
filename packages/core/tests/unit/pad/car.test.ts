import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadMujocoOnce, type MainModule } from '../../../src/engine/mujoco';
import { Sim } from '../../../src/engine/sim';
import { ackermann, findCars, maxCarSteer } from '../../../src/pad/car';
import { Pad, type PadInput } from '../../../src/pad/pad';
import { enc, repoPath, stepFor } from '../../helpers';

const CAR = readFileSync(repoPath('tests/fixtures/car.xml'));
const IDLE: PadInput = { forward: 0, strafe: 0, turn: 0, climb: 0, fast: false };
const yaw = (q: number[]) => Math.atan2(2 * (q[0] * q[3] + q[1] * q[2]), 1 - 2 * (q[2] ** 2 + q[3] ** 2));

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

function withCar(fn: (sim: Sim, pad: Pad) => void): void {
  const scene = '<mujoco><worldbody><geom name="floor" type="plane" size="5 5 0.1"/></worldbody><include file="car.xml"/></mujoco>';
  const sim = Sim.load(mj, new Map([['scene.xml', enc(scene)], ['car.xml', Uint8Array.from(CAR)]]), 'scene.xml');
  try {
    const pad = Pad.create(sim, 'car');
    if (typeof pad === 'string') throw new Error(pad);
    fn(sim, pad);
  } finally {
    sim.dispose();
  }
}
const speed = (sim: Sim) => Math.hypot(sim.data.qvel[0], sim.data.qvel[1]);

describe('ackermann', () => {
  it('steers the inner wheel more and speeds up the outer rear wheel', () => {
    const a = ackermann(0.5, 0.12, 0.055, 0.11);
    expect(a.left).toBeGreaterThan(0.5);
    expect(a.right).toBeLessThan(0.5);
    expect(a.right).toBeGreaterThan(0);
    expect(a.rearLeft).toBeLessThan(1);
    expect(a.rearRight).toBeGreaterThan(1);
    const b = ackermann(-0.5, 0.12, 0.055, 0.11);
    expect(b.left).toBeCloseTo(-a.right, 12);
    expect(b.right).toBeCloseTo(-a.left, 12);
    expect(b.rearLeft).toBeCloseTo(a.rearRight, 12);
    expect(ackermann(0, 0.12, 0.055, 0.11)).toEqual({ left: 0, right: 0, rearLeft: 1, rearRight: 1 });
  });
});

describe('car pad', () => {
  it('finds the car layout from the model', () => withCar((sim) => {
    const [car] = findCars(sim);
    expect(car).toMatchObject({ name: 'car', steer: { left: 'steer_left', right: 'steer_right' }, drive: { left: 'drive_rear_left', right: 'drive_rear_right' } });
    expect(car.wheelbase).toBeCloseTo(0.12, 6);
    expect(car.kingpin).toBeCloseTo(0.055, 6);
    expect(car.rearTrack).toBeCloseTo(0.11, 6);
    expect(car.maxSteer).toBeCloseTo(0.7854, 4);
    expect(car.top).toBe(25);
  }));

  it('drives every steering and drive actuator', () => withCar((_sim, pad) => {
    expect(pad.robots).toEqual(['car']);
    expect([...pad.driven].sort()).toEqual(['drive_rear_left', 'drive_rear_right', 'steer_left', 'steer_right']);
  }));

  it('turns left on a left input', () => withCar((sim, pad) => {
    const y0 = yaw([...sim.getBodyPose('car').quaternion]);
    stepFor(sim, 2, () => pad.update({ ...IDLE, forward: 1, turn: 1 }));
    expect(yaw([...sim.getBodyPose('car').quaternion]) - y0).toBeGreaterThan((30 * Math.PI) / 180);
    expect(pad.readout()).toMatch(/^Driving · [\d.]+ m\/s · steer \d+°$/);
  }));

  it('stops when the keys are released, and recentres the steering', () => withCar((sim, pad) => {
    stepFor(sim, 1, () => pad.update({ ...IDLE, forward: 1, turn: 0.5 }));
    expect(speed(sim)).toBeGreaterThan(0.1);
    stepFor(sim, 1, () => pad.update(IDLE));
    expect(speed(sim)).toBeLessThan(0.01);
    expect(sim.getCtrl().steer_left).toBe(0);
  }));

  it('goes twice as fast with Shift', () => withCar((sim, pad) => {
    stepFor(sim, 1, () => pad.update({ ...IDLE, forward: 1, fast: true }));
    expect(sim.getCtrl().drive_rear_left).toBe(25);
  }));

  it('keeps the Ackermann wheel-speed ratio with Shift held at full lock', () => withCar((sim, pad) => {
    pad.update({ ...IDLE, forward: 1, turn: 1, fast: true });
    const c = sim.getCtrl();
    const [car] = findCars(sim);
    const a = ackermann(maxCarSteer(car), car.wheelbase, car.kingpin, car.rearTrack);
    expect(c.drive_rear_right / c.drive_rear_left).toBeCloseTo(a.rearRight / a.rearLeft, 6);
    expect(c.drive_rear_right).toBeCloseTo(car.top, 6);
  }));

  it('explains a scene with no car', () => {
    const sim = Sim.load(mj, new Map([['s.xml', enc('<mujoco><worldbody><geom type="plane" size="1 1 0.1"/></worldbody></mujoco>')]]), 's.xml');
    try {
      expect(Pad.create(sim, 'car')).toMatch(/no car/);
    } finally {
      sim.dispose();
    }
  });
});
