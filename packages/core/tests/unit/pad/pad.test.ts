import { beforeAll, describe, expect, it } from 'vitest';
import { loadMujocoOnce, type MainModule } from '../../../src/engine/mujoco';
import { Sim } from '../../../src/engine/sim';
import { TURN_SHARE } from '../../../src/pad/kinematics';
import { Pad, type PadInput } from '../../../src/pad/pad';
import { enc, stepFor } from '../../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});
const load = (xml: string) => Sim.load(mj, new Map([['s.xml', enc(xml)]]), 's.xml');
const IDLE: PadInput = { forward: 0, strafe: 0, turn: 0, climb: 0, fast: false };
const pad = (sim: Sim, kind: 'drive' | 'omni' | 'quad', speed?: number) => {
  const p = Pad.create(sim, kind, speed);
  if (typeof p === 'string') throw new Error(p);
  return p;
};
const yaw = (q: number[]) => Math.atan2(2 * (q[0] * q[3] + q[1] * q[2]), 1 - 2 * (q[2] ** 2 + q[3] ** 2));

// A two-wheeled bot like PacBot's: wheels on the y axis, a caster at the back.
const DRIVE = `<mujoco>
  <option timestep="0.002" integrator="implicitfast"/>
  <worldbody>
    <geom name="floor" type="plane" size="5 5 0.1"/>
    <body name="bot" pos="0 0 0.032">
      <freejoint/>
      <inertial pos="-0.015 0 0" mass="0.3" diaginertia="0.00026 0.0005 0.0006"/>
      <geom type="box" size="0.055 0.05 0.025" mass="0.3"/>
      <geom type="sphere" pos="-0.04 0 -0.022" size="0.008" mass="0.01" friction="0.01 0.005 0.0001"/>
      <body name="lw" pos="0 0.055 0"><joint name="left_wheel" axis="0 1 0"/><geom type="cylinder" size="0.03 0.01" euler="90 0 0" mass="0.02"/></body>
      <body name="rw" pos="0 -0.055 0"><joint name="right_wheel" axis="0 1 0"/><geom type="cylinder" size="0.03 0.01" euler="90 0 0" mass="0.02"/></body>
    </body>
  </worldbody>
  <actuator>
    <velocity name="left_wheel" joint="left_wheel" kv="1" ctrlrange="-20 20" forcerange="-0.5 0.5"/>
    <velocity name="right_wheel" joint="right_wheel" kv="1" ctrlrange="-20 20" forcerange="-0.5 0.5"/>
  </actuator>
</mujoco>`;

describe('the drive pad', () => {
  it('drives forward along the bot\'s heading at half speed, full speed with Shift', () => {
    const sim = load(DRIVE);
    const p = pad(sim, 'drive');
    p.update({ ...IDLE, forward: 1 });
    expect(sim.getCtrl()).toEqual({ left_wheel: 10, right_wheel: 10 });
    p.update({ ...IDLE, forward: 1, fast: true });
    expect(sim.getCtrl()).toEqual({ left_wheel: 20, right_wheel: 20 });
    stepFor(sim, 1, () => p.update({ ...IDLE, forward: 1 }));
    const { position } = sim.getBodyPose('bot');
    expect(position[0]).toBeGreaterThan(0.1);
    expect(Math.abs(position[1])).toBeLessThan(0.03);
  });

  it('turns left on the spot', () => {
    const sim = load(DRIVE);
    const p = pad(sim, 'drive');
    stepFor(sim, 1, () => p.update({ ...IDLE, turn: 1 }));
    const turned = yaw(sim.getBodyPose('bot').quaternion);
    expect(turned).toBeGreaterThan(0.5);
    expect(turned).toBeLessThan(3); // gently: well under a half turn a second
  });

  it('stops the wheels once when the keys are released, then leaves them alone', () => {
    const sim = load(DRIVE);
    const p = pad(sim, 'drive');
    p.update({ ...IDLE, forward: 1 });
    p.update(IDLE);
    expect(sim.getCtrl()).toEqual({ left_wheel: 0, right_wheel: 0 });
    sim.setCtrl('left_wheel', 3); // e.g. a slider
    p.update(IDLE);
    expect(sim.getCtrl().left_wheel).toBe(3);
  });

  it('writes nothing while disabled (a program is driving)', () => {
    const sim = load(DRIVE);
    const p = pad(sim, 'drive');
    p.setEnabled(false);
    p.update({ ...IDLE, forward: 1 });
    expect(sim.getCtrl()).toEqual({ left_wheel: 0, right_wheel: 0 });
  });

  it('takes a speed from the exercise, and Shift doubles it up to the wheel\'s limit', () => {
    const sim = load(DRIVE);
    const p = pad(sim, 'drive', 6);
    p.update({ ...IDLE, forward: 1 });
    expect(sim.getCtrl().left_wheel).toBe(6);
    p.update({ ...IDLE, forward: 1, fast: true });
    expect(sim.getCtrl().left_wheel).toBe(12);
  });

  it('lists the wheels it drives and shows their speeds', () => {
    const sim = load(DRIVE);
    const p = pad(sim, 'drive');
    expect(p.driven).toEqual(['left_wheel', 'right_wheel']);
    p.update({ ...IDLE, forward: 1 });
    expect(p.readout()).toBe('left_wheel 10.0 · right_wheel 10.0');
  });

  it('explains when the scene has no wheels to drive', () => {
    const sim = load('<mujoco><worldbody><body><joint name="j"/><geom size=".1"/></body></worldbody><actuator><motor name="m" joint="j"/></actuator></mujoco>');
    expect(Pad.create(sim, 'drive')).toBe('This scene has no driven wheels (velocity actuators on a free-moving robot) for a drive pad.');
  });
});

// Two three-wheeled omni robots (no rollers: only the wheel layout matters here).
const omniBot = (name: string, x: number) => `
    <body name="${name}" pos="${x} 0 0.5"><freejoint/><geom type="cylinder" size="0.06 0.01" mass="0.5"/>
      ${[90, 210, 330].map((deg) => {
        const a = (deg * Math.PI) / 180;
        const [c, s] = [Math.cos(a).toFixed(4), Math.sin(a).toFixed(4)];
        return `<body pos="${(0.05 * Math.cos(a)).toFixed(4)} ${(0.05 * Math.sin(a)).toFixed(4)} 0"><joint name="${name}_w${deg}" axis="${c} ${s} 0"/><geom type="sphere" size="0.01" mass="0.01"/></body>`;
      }).join('\n      ')}
    </body>`;
const OMNI = `<mujoco><option gravity="0 0 0"/><worldbody>${omniBot('robot1', 0)}${omniBot('robot2', 1)}</worldbody>
  <actuator>${['robot1', 'robot2'].flatMap((r) => [90, 210, 330].map((d) => `<velocity name="${r}_w${d}" joint="${r}_w${d}" kv="1" ctrlrange="-30 30"/>`)).join('')}</actuator></mujoco>`;

describe('the omni pad', () => {
  it('finds each robot and drives only the selected one', () => {
    const sim = load(OMNI);
    const p = pad(sim, 'omni');
    expect(p.robots).toEqual(['robot1', 'robot2']);
    p.update({ ...IDLE, forward: 1 });
    const c = sim.getCtrl();
    expect(c.robot1_w90).toBeCloseTo(15);
    expect(c.robot1_w210).toBeCloseTo(-7.5);
    expect(c.robot2_w90).toBe(0);
    p.select(1);
    expect(sim.getCtrl().robot1_w90).toBe(0); // switching robots stops the one left behind
    p.update({ ...IDLE, turn: 1 });
    expect(sim.getCtrl().robot2_w90).toBeCloseTo(-15 * TURN_SHARE);
    expect(p.readout()).toBe('w90 -4.5 · w210 -4.5 · w330 -4.5'); // the robot's shared name prefix is left out
  });
});

// A quadcopter like Khojo's (1.5 kg, motors on the diagonals).
const QUAD = `<mujoco>
  <option timestep="0.002"/>
  <worldbody>
    <geom type="plane" size="20 20 0.1"/>
    <body name="drone" pos="0 0 1">
      <freejoint/>
      <inertial mass="1.5" pos="0 0 0" diaginertia="0.035 0.07 0.098"/>
      <geom type="box" size="0.15 0.15 0.03" contype="0" conaffinity="0"/>
      <site name="t1" pos="0.19 -0.19 0"/><site name="t2" pos="-0.19 0.19 0"/>
      <site name="t3" pos="0.19 0.19 0"/><site name="t4" pos="-0.19 -0.19 0"/>
    </body>
  </worldbody>
  <actuator>
    <motor name="m1" site="t1" gear="0 0 1 0 0 -0.016" ctrlrange="0 5.47"/>
    <motor name="m2" site="t2" gear="0 0 1 0 0 -0.016" ctrlrange="0 5.47"/>
    <motor name="m3" site="t3" gear="0 0 1 0 0 0.016" ctrlrange="0 5.47"/>
    <motor name="m4" site="t4" gear="0 0 1 0 0 0.016" ctrlrange="0 5.47"/>
  </actuator>
</mujoco>`;

describe('the quad pad', () => {
  it('stays idle until a key is pressed, then holds the drone level where it is', () => {
    const sim = load(QUAD);
    const p = pad(sim, 'quad');
    p.update(IDLE);
    expect(Object.values(sim.getCtrl())).toEqual([0, 0, 0, 0]);
    expect(p.readout()).toBe('Press a key to fly');
    p.update({ ...IDLE, climb: 1 });
    stepFor(sim, 0.1, () => p.update({ ...IDLE, climb: 1 }));
    const start = sim.getBodyPose('drone').position[2];
    stepFor(sim, 3, () => p.update(IDLE));
    const { position, quaternion } = sim.getBodyPose('drone');
    expect(Math.abs(position[2] - start)).toBeLessThan(0.25);
    expect(Math.abs(quaternion[0])).toBeGreaterThan(Math.cos((5 * Math.PI) / 360)); // tilted under 5°
    expect(p.readout()).toMatch(/^Flying · altitude 1\.\d\d m$/);
  });

  it('flies forward, climbs and yaws on command', () => {
    const sim = load(QUAD);
    const p = pad(sim, 'quad');
    stepFor(sim, 2, () => p.update({ ...IDLE, forward: 1 }));
    expect(sim.getBodyPose('drone').position[0]).toBeGreaterThan(0.3);
    const before = sim.getBodyPose('drone').position[2];
    stepFor(sim, 1, () => p.update({ ...IDLE, climb: 1 }));
    expect(sim.getBodyPose('drone').position[2]).toBeGreaterThan(before + 0.4);
    stepFor(sim, 1, () => p.update({ ...IDLE, turn: 1 }));
    expect(yaw(sim.getBodyPose('drone').quaternion)).toBeGreaterThan(0.5);
  });

  it('brakes to a stop when the keys are let go', () => {
    const sim = load(QUAD);
    const p = pad(sim, 'quad');
    stepFor(sim, 2, () => p.update({ ...IDLE, forward: 1 }));
    stepFor(sim, 3, () => p.update(IDLE));
    const v = sim.data.qvel;
    expect(Math.hypot(v[0], v[1])).toBeLessThan(0.2);
  });

  it('lets go of the motors when disabled or reset', () => {
    const sim = load(QUAD);
    const p = pad(sim, 'quad');
    stepFor(sim, 0.2, () => p.update({ ...IDLE, climb: 1 }));
    p.setEnabled(false);
    sim.setCtrl('m1', 1);
    stepFor(sim, 0.2, () => p.update({ ...IDLE, climb: 1 }));
    expect(sim.getCtrl().m1).toBe(1);
    p.setEnabled(true);
    p.reset();
    stepFor(sim, 0.1, () => p.update(IDLE));
    expect(sim.getCtrl().m1).toBe(1);
    expect(p.readout()).toBe('Press a key to fly');
  });

  it('explains when the scene has no four thrust motors', () => {
    expect(Pad.create(load(DRIVE), 'quad')).toBe('This scene has no drone with four thrust motors (site actuators) for a quad pad.');
  });
});
