import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadMujocoOnce, type MainModule } from '../../../src/engine/mujoco';
import { Sim } from '../../../src/engine/sim';
import { enc } from '../../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

// One damped hinge with a position servo, one free body, one slide joint driven
// by an unnamed motor with no ctrlrange. timestep 0.01 keeps step counts easy.
const SCENE = `<mujoco>
  <compiler angle="radian"/>
  <option timestep="0.01" gravity="0 0 0" integrator="implicitfast"/>
  <worldbody>
    <body name="link">
      <joint name="hinge" type="hinge" axis="0 0 1" range="-1 1" damping="0.1"/>
      <geom type="capsule" size="0.02" fromto="0 0 0 0.2 0 0" mass="0.1"/>
    </body>
    <body name="ball" pos="0 0 1"><freejoint/><geom type="sphere" size="0.05" mass="0.1"/></body>
    <body name="carriage" pos="1 0 0">
      <joint name="slide" type="slide" axis="1 0 0" range="-0.5 0.5"/>
      <geom type="box" size="0.05 0.05 0.05" mass="0.1"/>
    </body>
  </worldbody>
  <actuator>
    <position name="hinge_pos" joint="hinge" kp="1" ctrlrange="-0.8 0.8"/>
    <motor joint="slide"/>
  </actuator>
</mujoco>`;

const load = (xml = SCENE) => Sim.load(mj, new Map([['scene.xml', enc(xml)]]), 'scene.xml');

describe('Sim model info', () => {
  it('lists named hinge and slide joints only (not free joints)', () => {
    expect(load().jointNames).toEqual(['hinge', 'slide']);
  });

  it('lists actuators with their joint and ctrl range, naming unnamed ones by index', () => {
    expect(load().actuators).toEqual([
      { name: 'hinge_pos', joint: 'hinge', ctrlMin: -0.8, ctrlMax: 0.8 },
      // no ctrlrange -> falls back to the joint range
      { name: 'actuator_1', joint: 'slide', ctrlMin: -0.5, ctrlMax: 0.5 },
    ]);
  });

  it('falls back to ±π for an unlimited actuator on an unlimited joint', () => {
    const sim = load(`<mujoco><worldbody><body>
      <joint name="spin" type="hinge" limited="false"/><geom size="0.1"/>
    </body></worldbody><actuator><motor name="m" joint="spin"/></actuator></mujoco>`);
    expect(sim.actuators[0]).toMatchObject({ ctrlMin: -Math.PI, ctrlMax: Math.PI });
  });

  it('handles a scene with no actuators', () => {
    const sim = load('<mujoco><worldbody><body><freejoint/><geom size="0.1"/></body></worldbody></mujoco>');
    expect(sim.actuators).toEqual([]);
    expect(sim.jointNames).toEqual([]);
    expect(sim.advance(0.05, Infinity)).toBeGreaterThan(0);
  });

  it('finds the floor as the topmost plane geom, or 0 without one', () => {
    // The SO-101 tabletop room: table surface at z = 0, floor 75 cm below.
    const room = load(`<mujoco><worldbody>
      <geom name="table" type="box" size="0.4 0.4 0.015" pos="0.2 0 -0.015"/>
      <geom name="floor" type="plane" size="1 1.5 0.05" pos="0 0 -0.75"/>
    </worldbody></mujoco>`);
    expect(room.floorZ).toBeCloseTo(-0.75);
    // Hola-like room: sea and ocean planes sit below the arena floor robots drive on.
    const arena = load(`<mujoco><worldbody>
      <geom name="col_sea_level" type="plane" size="0 0 1" pos="0 0 -0.34"/>
      <geom name="ocean" type="plane" size="30 30 1" pos="0 0 -0.84"/>
      <geom name="arena_floor" type="plane" size="1.2 1.2 0.05" pos="0 0 0.0008"/>
    </worldbody></mujoco>`);
    expect(arena.floorZ).toBeCloseTo(0.0008);
    expect(load().floorZ).toBe(0); // the hinge scene has no plane
  });
});

describe('Sim control', () => {
  it('clamps ctrl to the actuator range', () => {
    const sim = load();
    sim.setCtrl('hinge_pos', 5);
    expect(sim.getCtrl().hinge_pos).toBeCloseTo(0.8);
    sim.setCtrl('hinge_pos', -5);
    expect(sim.getCtrl().hinge_pos).toBeCloseTo(-0.8);
  });

  it('refuses a NaN or infinite ctrl and keeps the last good one (MuJoCo would ignore every actuator)', () => {
    const sim = load();
    sim.setCtrl('hinge_pos', 0.5);
    expect(() => sim.setCtrl('hinge_pos', NaN)).toThrow('Actuator "hinge_pos" needs a finite value, got NaN');
    expect(() => sim.setCtrl('hinge_pos', -Infinity)).toThrow('got -Infinity');
    expect(sim.getCtrl().hinge_pos).toBe(0.5);
  });

  it('throws for an unknown actuator', () => {
    expect(() => load().setCtrl('nope', 0)).toThrow('Unknown actuator "nope"');
  });

  it('drives the hinge to the commanded position', () => {
    const sim = load();
    sim.setCtrl('hinge_pos', 0.5);
    for (let i = 0; i < 40; i += 1) sim.advance(0.05, Infinity);
    expect(sim.getJoints().hinge).toBeCloseTo(0.5, 1);
  });
});

describe('Sim initial pose and reset', () => {
  it('reset applies the initial pose to qpos and to the matching actuator ctrl', () => {
    const sim = load();
    sim.setInitial({ hinge: 0.3 });
    sim.reset();
    expect(sim.getJoints().hinge).toBeCloseTo(0.3);
    expect(sim.getCtrl().hinge_pos).toBeCloseTo(0.3);
    expect(sim.time).toBe(0);
  });

  it('gives the initial angle only to position servos, not to motors or velocity actuators', () => {
    const sim = load(`<mujoco><compiler angle="radian"/><option gravity="0 0 0"/><worldbody><body>
      <joint name="h" type="hinge" range="-2 2" damping="0.1"/><geom type="capsule" size="0.02" fromto="0 0 0 0.2 0 0"/>
    </body></worldbody><actuator>
      <position name="servo" joint="h" kp="1" ctrlrange="-2 2"/>
      <motor name="torque" joint="h" ctrlrange="-2 2"/>
      <velocity name="speed" joint="h" kv="1" ctrlrange="-2 2"/>
    </actuator></mujoco>`);
    sim.setInitial({ h: 1 });
    sim.reset();
    expect(sim.getCtrl()).toEqual({ servo: 1, torque: 0, speed: 0 });
    for (let i = 0; i < 40; i += 1) sim.advance(0.05, Infinity);
    expect(sim.getJoints().h).toBeCloseTo(1, 1); // holds instead of spinning away
  });

  it('throws for an unknown joint in the initial pose', () => {
    expect(() => load().setInitial({ elbow: 1 })).toThrow('Unknown joint "elbow"');
  });

  it('reset resumes a paused sim', () => {
    const sim = load();
    sim.pause();
    sim.reset();
    expect(sim.paused).toBe(false);
  });
});

describe('Sim.advance', () => {
  it('steps enough to cover the wall-clock time', () => {
    const sim = load();
    expect(sim.advance(0.05, Infinity)).toBe(5);
    expect(sim.time).toBeCloseTo(0.05);
  });

  it('carries leftover time between frames instead of dropping it', () => {
    const sim = load();
    let steps = 0;
    for (let i = 0; i < 5; i += 1) steps += sim.advance(0.004, Infinity);
    expect(steps).toBe(2);
  });

  it('caps a long gap (e.g. a hidden tab) at MAX_FRAME_DT', () => {
    expect(load().advance(5, Infinity)).toBe(10);
  });

  it('stops at the time budget and drops the backlog, so slow laptops slow down instead of freezing', () => {
    const sim = load();
    let t = 0;
    const now = () => (t += 4); // every clock read advances 4 ms
    expect(sim.advance(0.1, 10, now)).toBe(3);
    expect(sim.advance(0, 10, now)).toBe(0);
  });

  it('does nothing while paused', () => {
    const sim = load();
    sim.pause();
    expect(sim.advance(0.05, Infinity)).toBe(0);
    expect(sim.time).toBe(0);
    sim.resume();
    expect(sim.advance(0.05, Infinity)).toBe(5);
  });

  it('notifies step listeners until unsubscribed', () => {
    const sim = load();
    const cb = vi.fn();
    const off = sim.onStep(cb);
    sim.advance(0.05, Infinity);
    off();
    sim.advance(0.05, Infinity);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('calls before-step listeners ahead of every physics step, with the time it is stepping from', () => {
    const sim = load();
    const times: number[] = [];
    const off = sim.onBeforeStep(() => times.push(Math.round(sim.time * 100) / 100));
    sim.advance(0.03, Infinity);
    off();
    sim.advance(0.03, Infinity);
    expect(times).toEqual([0, 0.01, 0.02]);
  });

  it('pauses and notifies when MuJoCo resets itself after a bad state', () => {
    const sim = load();
    sim.advance(0.1, Infinity);
    const unstable = vi.fn();
    sim.onUnstable(unstable);
    sim.data.qpos[0] = Number.NaN;
    sim.advance(0.05, Infinity);
    expect(unstable).toHaveBeenCalledTimes(1);
    expect(sim.paused).toBe(true);
  });
});

describe('Sim.dispose', () => {
  it('is idempotent and makes advance a no-op', () => {
    const sim = load();
    sim.dispose();
    sim.dispose();
    expect(sim.disposed).toBe(true);
    expect(sim.advance(0.05, Infinity)).toBe(0);
  });
});

describe('Sim read-only accessors for ROS', () => {
  it('reads joint velocities, actuator forces and servo-ness', () => {
    const sim = load();
    sim.setCtrl('hinge_pos', 0.5);
    sim.advance(0.1, Infinity);
    expect(sim.getJointVelocities().hinge).toBeGreaterThan(0);
    expect(Object.keys(sim.getJointVelocities())).toEqual(['hinge', 'slide']);
    expect(sim.getActuatorForces().hinge_pos).not.toBe(0);
    expect(sim.isServo('hinge_pos')).toBe(true);
    expect(sim.isServo('actuator_1')).toBe(false);
    expect(() => sim.isServo('nope')).toThrow('Unknown actuator "nope"');
  });

  it('lists free bodies and reads their pose', () => {
    const sim = load();
    expect(sim.freeBodies).toEqual(['ball']);
    const pose = sim.getBodyPose('ball');
    expect(pose.position).toEqual([0, 0, 1]);
    expect(pose.quaternion).toEqual([1, 0, 0, 0]);
    expect(() => sim.getBodyPose('link')).toThrow('"link" is not a free body (free bodies: ball)');
  });
});

// A free "bot" with a downward rangefinder, a gyro and a body-mounted camera,
// above a floor; plus one fixed, unnamed camera in the world.
const SENSED = `<mujoco>
  <option timestep="0.01" gravity="0 0 0"/>
  <worldbody>
    <geom name="floor" type="plane" size="1 1 0.01"/>
    <camera pos="0 0 3" fovy="50"/>
    <body name="bot" pos="0.5 0 0.3">
      <freejoint/>
      <geom type="box" size="0.05 0.05 0.02" mass="0.2"/>
      <site name="tof" pos="0 0 -0.03" euler="180 0 0"/>
      <site name="imu"/>
      <camera name="belly" pos="0 0 -0.03" fovy="70" resolution="640 480"/>
    </body>
  </worldbody>
  <sensor>
    <rangefinder name="tof" site="tof"/>
    <gyro name="gyro" site="imu"/>
  </sensor>
</mujoco>`;

describe('Sim sensors, cameras and bodies', () => {
  it('lists sensors with their type and size, and reads their values', () => {
    const sim = load(SENSED);
    expect(sim.sensors).toEqual([
      { name: 'tof', type: 7, dim: 1 },
      { name: 'gyro', type: 3, dim: 3 },
    ]);
    const values = sim.getSensors();
    expect(values.tof).toHaveLength(1);
    expect(values.tof[0]).toBeCloseTo(0.27, 6); // 0.3 - 0.03 above the floor
    expect(values.gyro).toEqual([0, 0, 0]);
    sim.dispose();
  });

  it('has no sensors when the scene declares none', () => {
    const sim = load();
    expect(sim.sensors).toEqual([]);
    expect(sim.getSensors()).toEqual({});
    sim.dispose();
  });

  it('lists cameras by name, naming unnamed ones by index', () => {
    const sim = load(SENSED);
    expect(sim.cameras).toEqual(['camera_0', 'belly']);
    sim.dispose();
  });

  it('lists every named body and reads any body position', () => {
    const sim = load();
    expect(sim.bodyNames).toEqual(['link', 'ball', 'carriage']);
    expect(sim.getBodyPosition('carriage')).toEqual([1, 0, 0]);
    expect(() => sim.getBodyPosition('nope')).toThrow('Unknown body "nope" (bodies: link, ball, carriage)');
    sim.dispose();
  });
});

describe('Sim keyframes', () => {
  const KEYED = SCENE.replace('</mujoco>', `<keyframe>
    <key name="lifted" qpos="0.5  0 0 2 1 0 0 0  0.25" ctrl="0.5 0"/>
    <key qpos="0  0 0 1 1 0 0 0  0" ctrl="0 0"/>
  </keyframe></mujoco>`);

  it('lists keyframes by name, unnamed ones as key_<i>', () => {
    expect(load(KEYED).keyframes).toEqual(['lifted', 'key_1']);
  });

  it('resets into the chosen keyframe: joints, the free body and ctrl', () => {
    const sim = load(KEYED);
    sim.setKeyframe('lifted');
    sim.reset();
    expect(sim.getJoints()).toEqual({ hinge: 0.5, slide: 0.25 });
    expect(sim.getBodyPose('ball').position[2]).toBeCloseTo(2, 9);
    expect(sim.getCtrl().hinge_pos).toBe(0.5);
    expect(sim.keyframeCtrl('lifted')).toEqual({ hinge_pos: 0.5, actuator_1: 0 });
  });

  it('applies initial on top of the keyframe', () => {
    const sim = load(KEYED);
    sim.setKeyframe('lifted');
    sim.setInitial({ hinge: -0.25 });
    sim.reset();
    expect(sim.getJoints().hinge).toBe(-0.25);
    expect(sim.getJoints().slide).toBe(0.25);
  });

  it('refuses an unknown keyframe', () => {
    expect(() => load(KEYED).setKeyframe('nope')).toThrow('Unknown keyframe "nope" (keyframes: lifted, key_1)');
  });
});

describe('Sim limp', () => {
  it('takes the servos\' force away and gives it back; reset gives it back too', () => {
    const sim = load();
    sim.setCtrl('hinge_pos', 0.5);
    sim.setLimp(true);
    sim.advance(0.05, Infinity);
    expect(sim.getActuatorForces().hinge_pos).toBe(0);
    sim.setLimp(false);
    sim.advance(0.01, Infinity);
    expect(sim.getActuatorForces().hinge_pos).not.toBe(0);
    sim.setLimp(true);
    sim.reset();
    sim.setCtrl('hinge_pos', 0.5);
    sim.advance(0.01, Infinity);
    expect(sim.getActuatorForces().hinge_pos).not.toBe(0);
  });
});

describe('Sim servo gain', () => {
  it('overrides every position servo\'s kp and restores the model\'s, also on reset', () => {
    const sim = load();
    const kp = () => sim.model.actuator_gainprm[0];
    sim.setServoGain(2);
    expect(kp()).toBe(2);
    expect(sim.model.actuator_biasprm[1]).toBe(-2);
    sim.setServoGain(null);
    expect(kp()).toBe(1);
    sim.setServoGain(3);
    sim.reset();
    expect(kp()).toBe(1);
  });
});
