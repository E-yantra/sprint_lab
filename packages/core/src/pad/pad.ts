/**
 * Manual control of a robot from the keyboard and the on-screen pad: a
 * two-wheeled bot (drive), an omni-wheeled one (omni), a quadcopter (quad) or an
 * Ackermann car (car).
 * The layout (which wheels or motors, where, spinning which way) is read from
 * the compiled model, so an exercise only names the kind of pad it wants.
 * While a program drives the robot the pad is disabled and writes nothing.
 */
import { readName } from '../engine/mujoco';
import type { Sim } from '../engine/sim';
import { ackermann, findCars, maxCarSteer, type CarRobot } from './car';
import { brake, mixer, stabilise, wheelSpeeds, type QuadTarget, type Thruster, type Wheel, type Wrench } from './kinematics';

export type PadKind = 'drive' | 'omni' | 'quad' | 'car';
/** Each axis in -1..1: forward, strafe left, turn left (counter-clockwise), climb; fast = Shift. */
export interface PadInput { forward: number; strafe: number; turn: number; climb: number; fast: boolean }

const JNT_FREE = 0;
const JNT_HINGE = 3;
const TRN_JOINT = 0;
const TRN_SITE = 4;
const BIAS_AFFINE = 1;
const NBIAS = 10;
/** Quad: tilt (rad) for a held key (about 2 m/s once braking balances it), climb rate (m/s) and yaw rate (rad/s); Shift doubles each. */
const TILT = 0.2;
/** The most the hold ever tilts the drone, braking included. */
const MAX_TILT = 0.4;
const CLIMB = 1;
const YAW_RATE = 1.5;

interface Frame { pos: [number, number, number]; rot: number[] }

/** The robot's frame now: world position and row-major rotation of its root body. */
export function frameOf(sim: Sim, body: number): Frame {
  const p = sim.data.xpos;
  const r = sim.data.xmat;
  return { pos: [p[3 * body], p[3 * body + 1], p[3 * body + 2]], rot: Array.from(r.subarray(9 * body, 9 * body + 9) as Float64Array) };
}

/** A world point (or, with `vector`, a direction) in the robot's frame. */
export function toLocal(f: Frame, v: ArrayLike<number>, vector = false): [number, number, number] {
  const d = vector ? [v[0], v[1], v[2]] : [v[0] - f.pos[0], v[1] - f.pos[1], v[2] - f.pos[2]];
  return [0, 1, 2].map((c) => f.rot[c] * d[0] + f.rot[3 + c] * d[1] + f.rot[6 + c] * d[2]) as [number, number, number];
}

/** Root bodies that move freely (have a free joint), with that joint's first velocity index. */
export function freeRoots(sim: Sim): Map<number, number> {
  const m = sim.model;
  const roots = new Map<number, number>();
  for (let j = 0; j < m.njnt; j += 1) if (m.jnt_type[j] === JNT_FREE) roots.set(m.jnt_bodyid[j], m.jnt_dofadr[j]);
  return roots;
}

export const bodyName = (sim: Sim, b: number) => readName(sim.model, sim.model.name_bodyadr[b]) || `body_${b}`;

interface WheelRobot { name: string; wheels: Wheel[]; top: number }

function findWheelRobots(sim: Sim): WheelRobot[] {
  const m = sim.model;
  const roots = freeRoots(sim);
  const byRoot = new Map<number, Wheel[]>();
  const tops = new Map<number, number>();
  for (let i = 0; i < m.nu; i += 1) {
    const velocity = m.actuator_biastype[i] === BIAS_AFFINE && m.actuator_biasprm[NBIAS * i + 1] === 0 && m.actuator_biasprm[NBIAS * i + 2] !== 0;
    if (m.actuator_trntype[i] !== TRN_JOINT || !velocity) continue;
    const j = m.actuator_trnid[2 * i];
    if (m.jnt_type[j] !== JNT_HINGE) continue;
    const root = m.body_rootid[m.jnt_bodyid[j]];
    if (!roots.has(root)) continue;
    const f = frameOf(sim, root);
    const pos = toLocal(f, sim.data.xanchor.subarray(3 * j, 3 * j + 3));
    const axis = toLocal(f, sim.data.xaxis.subarray(3 * j, 3 * j + 3), true);
    const gear = m.actuator_gear[6 * i] || 1;
    const { name, ctrlMin, ctrlMax } = sim.actuators[i];
    const list = byRoot.get(root) ?? [];
    list.push({ actuator: name, pos: [pos[0], pos[1]], axis, gear });
    byRoot.set(root, list);
    tops.set(root, Math.min(tops.get(root) ?? Infinity, Math.min(Math.abs(ctrlMin), Math.abs(ctrlMax)) / Math.abs(gear)));
  }
  return [...byRoot].map(([root, wheels]) => ({ name: bodyName(sim, root), wheels, top: tops.get(root)! }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

interface Drone {
  name: string;
  root: number;
  dof: number;
  mix: (w: Wrench) => number[];
  thrusters: Thruster[];
  mass: number;
  inertia: [number, number, number];
}

function findDrones(sim: Sim): Drone[] {
  const m = sim.model;
  const roots = freeRoots(sim);
  const byRoot = new Map<number, Thruster[]>();
  for (let i = 0; i < m.nu; i += 1) {
    if (m.actuator_trntype[i] !== TRN_SITE || m.actuator_gear[6 * i + 2] === 0) continue;
    const site = m.actuator_trnid[2 * i];
    const root = m.body_rootid[m.site_bodyid[site]];
    if (!roots.has(root)) continue;
    const pos = toLocal(frameOf(sim, root), sim.data.site_xpos.subarray(3 * site, 3 * site + 3));
    const list = byRoot.get(root) ?? [];
    list.push({ actuator: sim.actuators[i].name, pos: [pos[0], pos[1]], force: m.actuator_gear[6 * i + 2], yaw: m.actuator_gear[6 * i + 5], ctrlMax: sim.actuators[i].ctrlMax });
    byRoot.set(root, list);
  }
  const drones: Drone[] = [];
  for (const [root, thrusters] of byRoot) {
    const mix = mixer(thrusters);
    if (!mix) continue;
    drones.push({
      name: bodyName(sim, root), root, dof: roots.get(root)!, mix, thrusters,
      mass: m.body_subtreemass[root],
      inertia: [m.body_inertia[3 * root], m.body_inertia[3 * root + 1], m.body_inertia[3 * root + 2]],
    });
  }
  return drones.sort((a, b) => a.name.localeCompare(b.name));
}

/** Length of the prefix every name shares, up to and including its last _ (r1_base_left_wheel, r1_base_back_wheel: "r1_base_"). */
function sharedPrefix(names: string[]): number {
  if (names.length < 2) return 0;
  let n = 0;
  while (names.every((s) => s[n] !== undefined && s[n] === names[0][n])) n += 1;
  return names[0].lastIndexOf('_', n - 1) + 1;
}

export class Pad {
  private enabled = true;
  private index = 0;
  /** Wheels: the last update drove them, so the next idle one stops them. */
  private moving = false;
  /** Quad: flying under the attitude hold, toward `target`, until disabled or reset. */
  private stopHold: (() => void) | null = null;
  private target: QuadTarget = { roll: 0, pitch: 0, yawRate: 0, climb: 0 };
  /** Car: the steering angle last applied (rad, positive = left). */
  private carSteer = 0;

  private constructor(
    private readonly sim: Sim,
    readonly kind: PadKind,
    private readonly wheelRobots: WheelRobot[],
    private readonly drones: Drone[],
    private readonly speed: number | undefined,
    private readonly cars: CarRobot[] = [],
  ) {}

  /** The pad for this scene, or why the scene cannot have one. */
  static create(sim: Sim, kind: PadKind, speed?: number): Pad | string {
    if (kind === 'car') {
      const cars = findCars(sim);
      if (cars.length === 0) return 'This scene has no car (two steering servos and two driven rear wheels on a free-moving robot) for a car pad.';
      return new Pad(sim, kind, [], [], speed, cars);
    }
    if (kind === 'quad') {
      const drones = findDrones(sim);
      if (drones.length === 0) return 'This scene has no drone with four thrust motors (site actuators) for a quad pad.';
      return new Pad(sim, kind, [], drones, speed);
    }
    const robots = findWheelRobots(sim);
    if (robots.length === 0) return `This scene has no driven wheels (velocity actuators on a free-moving robot) for a ${kind} pad.`;
    return new Pad(sim, kind, robots, [], speed);
  }

  /** The robots it can drive (root body names); `select` picks one. */
  get robots(): string[] {
    if (this.kind === 'car') return this.cars.map((c) => c.name);
    return this.kind === 'quad' ? this.drones.map((d) => d.name) : this.wheelRobots.map((r) => r.name);
  }

  get selected(): number {
    return this.index;
  }

  /** Every actuator the pad drives, so the panel can leave them out of its sliders. */
  get driven(): string[] {
    if (this.kind === 'car') return this.cars.flatMap((c) => [c.steer.left, c.steer.right, c.drive.left, c.drive.right]);
    return this.kind === 'quad'
      ? this.drones.flatMap((d) => d.thrusters.map((t) => t.actuator))
      : this.wheelRobots.flatMap((r) => r.wheels.map((w) => w.actuator));
  }

  select(index: number): void {
    if (index === this.index || index < 0 || index >= this.robots.length) return;
    this.stopRobot();
    this.index = index;
  }

  /** Apply the driver's input; called once a frame. */
  update(input: PadInput): void {
    if (!this.enabled) return;
    if (this.kind === 'quad') this.steer(input);
    else if (this.kind === 'car') this.driveCar(input);
    else this.drive(input);
  }

  /** Off while a program drives the robot: lets go of it and writes nothing. */
  setEnabled(on: boolean): void {
    if (!on) this.letGo();
    this.enabled = on;
  }

  /** After the simulation restarts: back to idle (the restart already zeroed every ctrl). */
  reset(): void {
    this.letGo();
  }

  dispose(): void {
    this.letGo();
  }

  /** One line for the panel: wheel speeds, or the drone's state. */
  readout(): string {
    if (this.kind === 'car') {
      const car = this.cars[this.index];
      const v = this.sim.data.qvel;
      return `Driving · ${Math.hypot(v[car.dof], v[car.dof + 1]).toFixed(2)} m/s · steer ${Math.round(Math.abs(this.carSteer) * 180 / Math.PI)}°`;
    }
    if (this.kind === 'quad') {
      if (!this.stopHold) return 'Press a key to fly';
      const z = this.sim.data.xpos[3 * this.drones[this.index].root + 2];
      return `Flying · altitude ${z.toFixed(2)} m`;
    }
    const ctrl = this.sim.getCtrl();
    const names = this.wheelRobots[this.index].wheels.map((w) => w.actuator);
    const cut = sharedPrefix(names);
    return names.map((n) => `${n.slice(cut)} ${(ctrl[n] ?? 0).toFixed(1)}`).join(' · ');
  }

  private drive(input: PadInput): void {
    const robot = this.wheelRobots[this.index];
    const intent = { forward: input.forward, strafe: this.kind === 'omni' ? input.strafe : 0, turn: input.turn };
    const active = intent.forward !== 0 || intent.strafe !== 0 || intent.turn !== 0;
    if (!active && !this.moving) return;
    const base = this.speed === undefined ? robot.top / 2 : Math.min(this.speed, robot.top);
    const fast = this.speed === undefined ? robot.top : Math.min(2 * this.speed, robot.top);
    for (const [name, value] of Object.entries(wheelSpeeds(robot.wheels, intent, input.fast ? fast : base))) this.sim.setCtrl(name, value);
    this.moving = active;
  }

  /** Car: hold to drive, steer while held; letting go stops the wheels and recentres the steering. */
  private driveCar(input: PadInput): void {
    const car = this.cars[this.index];
    const active = input.forward !== 0 || input.turn !== 0;
    if (!active && !this.moving) return;
    const base = this.speed === undefined ? car.top / 2 : Math.min(this.speed, car.top);
    const fast = this.speed === undefined ? car.top : Math.min(2 * this.speed, car.top);
    const omega = input.forward * (input.fast ? fast : base) * car.driveSign;
    this.carSteer = input.turn * maxCarSteer(car);
    const a = ackermann(this.carSteer, car.wheelbase, car.kingpin, car.rearTrack);
    // Slow both wheels together so the outer one stays within top: clipping it alone would break the ratio.
    const scale = Math.min(1, car.top / (Math.abs(omega) * Math.max(a.rearLeft, a.rearRight) || 1));
    this.sim.setCtrl(car.steer.left, a.left * car.steerSign);
    this.sim.setCtrl(car.steer.right, a.right * car.steerSign);
    this.sim.setCtrl(car.drive.left, omega * a.rearLeft * scale);
    this.sim.setCtrl(car.drive.right, omega * a.rearRight * scale);
    this.moving = active;
  }

  private steer(input: PadInput): void {
    const scale = input.fast ? 2 : 1;
    this.target = {
      pitch: input.forward * TILT * scale,
      roll: -input.strafe * TILT * scale, // a positive roll tilts the thrust to the right (-y)
      yawRate: input.turn * YAW_RATE * scale,
      climb: input.climb * CLIMB * scale,
    };
    const active = input.forward !== 0 || input.strafe !== 0 || input.turn !== 0 || input.climb !== 0;
    if (active && !this.stopHold) this.stopHold = this.sim.onBeforeStep(() => this.hold());
  }

  /** The attitude hold, every physics step: measure, then set the four motors. */
  private hold(): void {
    const d = this.drones[this.index];
    const q = this.sim.data.xquat.subarray(4 * d.root, 4 * d.root + 4) as Float64Array;
    const v = this.sim.data.qvel;
    const [w, x, y, z] = q;
    const state = {
      roll: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
      pitch: Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))),
      p: v[d.dof + 3],
      q: v[d.dof + 4],
      r: v[d.dof + 5],
      vz: v[d.dof + 2],
    };
    const heading = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
    const [vx, vy] = [v[d.dof], v[d.dof + 1]];
    const forward = Math.cos(heading) * vx + Math.sin(heading) * vy;
    const left = -Math.sin(heading) * vx + Math.cos(heading) * vy;
    const ctrl = d.mix(stabilise(state, brake(this.target, forward, left, MAX_TILT), d));
    d.thrusters.forEach((t, i) => this.sim.setCtrl(t.actuator, ctrl[i]));
  }

  private stopRobot(): void {
    if (this.kind === 'quad') {
      this.letGo();
      return;
    }
    if (this.moving && this.kind === 'car') for (const n of this.driven.slice(4 * this.index, 4 * this.index + 4)) this.sim.setCtrl(n, 0);
    else if (this.moving) for (const w of this.wheelRobots[this.index].wheels) this.sim.setCtrl(w.actuator, 0);
    this.carSteer = 0;
    this.moving = false;
  }

  private letGo(): void {
    this.stopHold?.();
    this.stopHold = null;
    this.moving = false;
  }
}
