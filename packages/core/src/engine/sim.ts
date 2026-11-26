/**
 * Sim: one compiled MuJoCo scene plus the small API the UI (and, in Part 2,
 * Python) uses to drive it. Knows nothing about three.js or the DOM.
 */
import { compileScene, readName, type MainModule, type MjData, type MjModel } from './mujoco';

const JNT_FREE = 0;
const JNT_SLIDE = 2;
const JNT_HINGE = 3;
const TRN_JOINT = 0;
const BIAS_AFFINE = 1;
/** mjNBIAS: biasprm entries per actuator. */
const NBIAS = 10;
/** mjNGAIN: gainprm entries per actuator. */
const NGAIN = 10;
/** Float slack so 0.05 / 0.01 gives 5 steps, not 4. */
const EPS = 1e-9;

/** Longest wall-clock gap one frame may simulate (hidden tab, breakpoint). */
export const MAX_FRAME_DT = 0.1;

export interface ActuatorInfo {
  name: string;
  /** Joint this actuator drives directly, or null (tendon, site, unnamed transmission). */
  joint: string | null;
  ctrlMin: number;
  ctrlMax: number;
}

export interface SensorInfo {
  name: string;
  /** mjtSensor value, e.g. 7 for a rangefinder (see ui/readouts.ts for units). */
  type: number;
  /** Number of values the sensor writes into sensordata. */
  dim: number;
}

/** A controller the sim waits for at every `period`-th physics step (a robot's policy brain). */
export interface ControlLoop {
  /** Physics steps between control steps (4 at a 0.005 s timestep: 50 Hz). */
  readonly period: number;
  /** Called at each control step, before its physics step; the sim waits for a returned promise. */
  act(): void | Promise<void>;
}

export class Sim {
  readonly actuators: ActuatorInfo[] = [];
  readonly jointNames: string[] = [];
  private readonly qposAdr = new Map<string, number>();
  private readonly dofAdr = new Map<string, number>();
  private readonly freeBodyIndex = new Map<string, number>();
  /** Bodies with a free joint (e.g. a cube), by name. */
  readonly freeBodies: string[] = [];
  /** Every named body except the world, in model order. */
  readonly bodyNames: string[] = [];
  private readonly bodyIndex = new Map<string, number>();
  readonly sensors: SensorInfo[] = [];
  private readonly sensorAdr: number[] = [];
  /** MuJoCo cameras by id; unnamed ones are camera_<id>. */
  readonly cameras: string[] = [];
  /** <key>s by index; unnamed ones are key_<i>. */
  readonly keyframes: string[] = [];
  private keyframe = -1;
  private readonly actuatorIndex = new Map<string, number>();
  /** Actuators whose ctrl is a target position (position servos), by index. */
  private readonly isServo_: boolean[] = [];
  private initial: Record<string, number> = {};
  private lag = 0;
  private isPaused = false;
  private isDisposed = false;
  private readonly stepListeners = new Set<() => void>();
  private readonly beforeStepListeners = new Set<() => void>();
  private readonly unstableListeners = new Set<() => void>();
  private readonly controlErrorListeners = new Set<(err: unknown) => void>();
  private loop: ControlLoop | null = null;
  private steps = 0;
  /** stepCount whose control step already ran, so a frame that stops mid-way never runs it twice. */
  private actedAt = -1;
  private gen = 0;
  /** The model's servo gain/bias while overridden: actuator index -> [gainprm0, biasprm1, biasprm2]. */
  private servoSaved: Map<number, [number, number, number]> | null = null;

  private constructor(
    private readonly mj: MainModule,
    readonly model: MjModel,
    readonly data: MjData,
  ) {
    const jointNameById: string[] = [];
    for (let j = 0; j < model.njnt; j += 1) {
      const name = readName(model, model.name_jntadr[j]) || `joint_${j}`;
      jointNameById.push(name);
      const type = model.jnt_type[j];
      if (type === JNT_HINGE || type === JNT_SLIDE) {
        this.jointNames.push(name);
        this.qposAdr.set(name, model.jnt_qposadr[j]);
        this.dofAdr.set(name, model.jnt_dofadr[j]);
      } else if (type === JNT_FREE) {
        const body = model.jnt_bodyid[j];
        const bodyName = readName(model, model.name_bodyadr[body]);
        if (bodyName) {
          this.freeBodies.push(bodyName);
          this.freeBodyIndex.set(bodyName, body);
        }
      }
    }
    for (let i = 0; i < model.nu; i += 1) {
      const name = readName(model, model.name_actuatoradr[i]) || `actuator_${i}`;
      const jointId = model.actuator_trntype[i] === TRN_JOINT ? model.actuator_trnid[2 * i] : -1;
      let ctrlMin = model.actuator_ctrlrange[2 * i];
      let ctrlMax = model.actuator_ctrlrange[2 * i + 1];
      if (!(ctrlMin < ctrlMax)) {
        // No ctrlrange (stored as 0 0): use the joint's range, else ±π.
        const jMin = jointId >= 0 ? model.jnt_range[2 * jointId] : 0;
        const jMax = jointId >= 0 ? model.jnt_range[2 * jointId + 1] : 0;
        [ctrlMin, ctrlMax] = jMin < jMax ? [jMin, jMax] : [-Math.PI, Math.PI];
      }
      this.actuatorIndex.set(name, i);
      // A position servo has affine bias -kp·q; velocity actuators have affine bias
      // with no q term, motors have none. Only servos take an angle as their ctrl.
      this.isServo_.push(model.actuator_biastype[i] === BIAS_AFFINE && model.actuator_biasprm[i * NBIAS + 1] !== 0);
      this.actuators.push({
        name,
        joint: jointId >= 0 ? jointNameById[jointId] : null,
        ctrlMin,
        ctrlMax,
      });
    }
    for (let b = 1; b < model.nbody; b += 1) {
      const name = readName(model, model.name_bodyadr[b]);
      if (name) {
        this.bodyNames.push(name);
        this.bodyIndex.set(name, b);
      }
    }
    for (let s = 0; s < model.nsensor; s += 1) {
      this.sensors.push({
        name: readName(model, model.name_sensoradr[s]) || `sensor_${s}`,
        type: model.sensor_type[s],
        dim: model.sensor_dim[s],
      });
      this.sensorAdr.push(model.sensor_adr[s]);
    }
    for (let c = 0; c < model.ncam; c += 1) {
      this.cameras.push(readName(model, model.name_camadr[c]) || `camera_${c}`);
    }
    for (let k = 0; k < model.nkey; k += 1) {
      this.keyframes.push(readName(model, model.name_keyadr[k]) || `key_${k}`);
    }
  }

  /** Compile a scene (throws SceneError) and reset it. */
  static load(mj: MainModule, files: Map<string, Uint8Array>, scenePath: string): Sim {
    const model = compileScene(mj, files, scenePath);
    const sim = new Sim(mj, model, new mj.MjData(model));
    sim.reset();
    return sim;
  }

  get paused(): boolean {
    return this.isPaused;
  }

  get disposed(): boolean {
    return this.isDisposed;
  }

  get time(): number {
    return this.data.time;
  }

  /** Physics steps since the last reset. */
  get stepCount(): number {
    return this.steps;
  }

  /** Changes on every reset and on dispose: an action computed from an earlier state is stale. */
  get generation(): number {
    return this.gen;
  }

  get controlled(): boolean {
    return this.loop !== null;
  }

  setControlLoop(loop: ControlLoop | null): void {
    if (loop && !(Number.isInteger(loop.period) && loop.period >= 1)) {
      throw new Error(`period must be a whole number of physics steps (got ${loop.period})`);
    }
    this.loop = loop;
    this.actedAt = -1;
  }

  onControlError(cb: (err: unknown) => void): () => void {
    this.controlErrorListeners.add(cb);
    return () => this.controlErrorListeners.delete(cb);
  }

  /** Height of the scene's floor: the topmost plane geom — sea and outer planes
      sit below the floor the robot works on — or 0 when the scene has none. */
  get floorZ(): number {
    let z = 0;
    let found = false;
    for (let i = 0; i < this.model.ngeom; i += 1) {
      if (this.model.geom_type[i] !== 0 /* mjGEOM_PLANE */) continue;
      const h = this.data.geom_xpos[i * 3 + 2];
      if (!found || h > z) z = h;
      found = true;
    }
    return z;
  }

  /** Joint name -> position (rad for hinges, m for slides). */
  getJoints(): Record<string, number> {
    const qpos = this.data.qpos;
    const out: Record<string, number> = {};
    for (const [name, adr] of this.qposAdr) out[name] = qpos[adr];
    return out;
  }

  getCtrl(): Record<string, number> {
    const ctrl = this.data.ctrl;
    const out: Record<string, number> = {};
    this.actuators.forEach((a, i) => {
      out[a.name] = ctrl[i];
    });
    return out;
  }

  /** Joint name -> velocity (rad/s for hinges, m/s for slides). */
  getJointVelocities(): Record<string, number> {
    const qvel = this.data.qvel;
    const out: Record<string, number> = {};
    for (const [name, adr] of this.dofAdr) out[name] = qvel[adr];
    return out;
  }

  /** Actuator name -> force or torque it applies now. */
  getActuatorForces(): Record<string, number> {
    const force = this.data.actuator_force;
    const out: Record<string, number> = {};
    this.actuators.forEach((a, i) => {
      out[a.name] = force[i];
    });
    return out;
  }

  /** True for a position servo, whose ctrl is a target angle. */
  isServo(actuator: string): boolean {
    const i = this.actuatorIndex.get(actuator);
    if (i === undefined) throw new Error(`Unknown actuator "${actuator}"`);
    return this.isServo_[i];
  }

  /** World pose of a free body; quaternion in MuJoCo order (w, x, y, z). */
  getBodyPose(name: string): { position: [number, number, number]; quaternion: [number, number, number, number] } {
    const b = this.freeBodyIndex.get(name);
    if (b === undefined) {
      throw new Error(`"${name}" is not a free body (free bodies: ${this.freeBodies.join(', ') || 'none'})`);
    }
    const p = this.data.xpos;
    const q = this.data.xquat;
    return {
      position: [p[3 * b], p[3 * b + 1], p[3 * b + 2]],
      quaternion: [q[4 * b], q[4 * b + 1], q[4 * b + 2], q[4 * b + 3]],
    };
  }

  /** World position of any named body. */
  getBodyPosition(name: string): [number, number, number] {
    const b = this.bodyIndex.get(name);
    if (b === undefined) throw new Error(`Unknown body "${name}" (bodies: ${this.bodyNames.join(', ') || 'none'})`);
    const p = this.data.xpos;
    return [p[3 * b], p[3 * b + 1], p[3 * b + 2]];
  }

  /** Sensor name -> its values (a rangefinder reads -1 when its ray hits nothing). */
  getSensors(): Record<string, number[]> {
    const data = this.data.sensordata;
    const out: Record<string, number[]> = {};
    this.sensors.forEach((s, i) => {
      const adr = this.sensorAdr[i];
      out[s.name] = Array.from(data.subarray(adr, adr + s.dim) as Float64Array);
    });
    return out;
  }

  setCtrl(name: string, value: number): void {
    const i = this.actuatorIndex.get(name);
    if (i === undefined) throw new Error(`Unknown actuator "${name}"`);
    // One non-finite ctrl makes MuJoCo ignore every actuator, so the whole robot goes limp.
    if (!Number.isFinite(value)) throw new RangeError(`Actuator "${name}" needs a finite value, got ${value}`);
    const { ctrlMin, ctrlMax } = this.actuators[i];
    this.data.ctrl[i] = Math.min(ctrlMax, Math.max(ctrlMin, value));
  }

  /** Pose applied on every reset: joint name -> position (rad / m). */
  setInitial(pose: Record<string, number>): void {
    for (const name of Object.keys(pose)) {
      if (!this.qposAdr.has(name)) {
        throw new Error(`Unknown joint "${name}" (joints: ${this.jointNames.join(', ') || 'none'})`);
      }
    }
    this.initial = { ...pose };
  }

  /** Keyframe every reset starts from (null: the model's defaults). */
  setKeyframe(name: string | null): void {
    this.keyframe = name === null ? -1 : this.keyIndex(name);
  }

  /** A keyframe's ctrl: actuator name -> value. */
  keyframeCtrl(name: string): Record<string, number> {
    const k = this.keyIndex(name);
    const ctrl = this.model.key_ctrl;
    return Object.fromEntries(this.actuators.map((a, i) => [a.name, ctrl[k * this.model.nu + i]]));
  }

  private keyIndex(name: string): number {
    const k = this.keyframes.indexOf(name);
    if (k === -1) throw new Error(`Unknown keyframe "${name}" (keyframes: ${this.keyframes.join(', ') || 'none'})`);
    return k;
  }

  /** Torque off: every position servo stops pushing (joint damping and friction remain). */
  setLimp(on: boolean): void {
    this.setServoGain(on ? 0 : null);
  }

  /**
   * Every position servo's stiffness: kp (0 is limp, kv dropped too), or null for the model's own.
   * For a robot whose controller holds it differently from its model, e.g. a standby pose.
   */
  setServoGain(kp: number | null): void {
    const m = this.model;
    if (!this.servoSaved) {
      if (kp === null) return;
      const saved = new Map<number, [number, number, number]>();
      this.isServo_.forEach((servo, i) => {
        if (servo) saved.set(i, [m.actuator_gainprm[i * NGAIN], m.actuator_biasprm[i * NBIAS + 1], m.actuator_biasprm[i * NBIAS + 2]]);
      });
      this.servoSaved = saved;
    }
    for (const [i, [gain, bias1, bias2]] of this.servoSaved) {
      m.actuator_gainprm[i * NGAIN] = kp ?? gain;
      m.actuator_biasprm[i * NBIAS + 1] = kp === null ? bias1 : -kp;
      m.actuator_biasprm[i * NBIAS + 2] = kp === 0 ? 0 : bias2;
    }
    if (kp === null) this.servoSaved = null;
  }

  reset(): void {
    if (this.isDisposed) return;
    this.setServoGain(null);
    if (this.keyframe >= 0) this.mj.mj_resetDataKeyframe(this.model, this.data, this.keyframe);
    else this.mj.mj_resetData(this.model, this.data);
    for (const [name, value] of Object.entries(this.initial)) {
      this.data.qpos[this.qposAdr.get(name)!] = value;
      // mj_resetData zeroes ctrl; without this the servos would drag the arm back to 0.
      this.actuators.forEach((a, i) => {
        if (a.joint === name && this.isServo_[i]) this.setCtrl(a.name, value);
      });
    }
    this.mj.mj_forward(this.model, this.data);
    this.lag = 0;
    this.isPaused = false;
    this.steps = 0;
    this.actedAt = -1;
    this.gen += 1;
  }

  pause(): void {
    this.isPaused = true;
  }

  resume(): void {
    if (!this.isDisposed) this.isPaused = false;
  }

  /**
   * Advance toward wall-clock time. Leftover time carries to the next frame;
   * after `budgetMs` of stepping the backlog is dropped (slow laptop -> slower
   * sim, not a frozen tab). Returns the number of mj_step calls.
   */
  advance(wallDt: number, budgetMs = 10, now: () => number = () => performance.now()): number {
    if (this.loop) throw new Error('This sim has a control loop: step it with advanceAsync');
    if (this.isPaused || this.isDisposed) return 0;
    const timestep = this.model.opt.timestep;
    this.lag += Math.min(MAX_FRAME_DT, Math.max(0, wallDt));
    const start = now();
    const timeBefore = this.data.time;
    let steps = 0;
    while (this.lag >= timestep - EPS) {
      if (!this.physicsStep(timeBefore, steps)) return steps + 1;
      steps += 1;
      if (now() - start > budgetMs) {
        this.lag = 0;
        break;
      }
    }
    if (steps > 0) for (const cb of this.stepListeners) cb();
    return steps;
  }

  /**
   * advance() for a sim with a control loop: at each control step it calls the loop and waits for
   * it before stepping on, so every action is computed from the state at its own step. A reset,
   * dispose or pause while an action is awaited ends this call; the action of a reset or disposed
   * sim is the loop's to drop (see generation).
   */
  async advanceAsync(wallDt: number, budgetMs = 10, now: () => number = () => performance.now()): Promise<number> {
    const loop = this.loop;
    if (!loop) return this.advance(wallDt, budgetMs, now);
    if (this.isPaused || this.isDisposed) return 0;
    const timestep = this.model.opt.timestep;
    this.lag += Math.min(MAX_FRAME_DT, Math.max(0, wallDt));
    const start = now();
    const timeBefore = this.data.time;
    const gen = this.gen;
    let steps = 0;
    while (this.lag >= timestep - EPS) {
      if (this.steps % loop.period === 0 && this.actedAt !== this.steps) {
        this.actedAt = this.steps;
        try {
          const pending = loop.act();
          if (pending) await pending;
        } catch (err) {
          if (gen === this.gen && !this.isDisposed) this.controlFailed(err);
          return steps;
        }
        if (gen !== this.gen || this.isDisposed || this.isPaused || this.loop !== loop) {
          // Paused (or replaced) mid-frame: the rest of this frame's time is not owed later.
          if (gen === this.gen) this.lag = 0;
          return steps;
        }
      }
      if (!this.physicsStep(timeBefore, steps)) return steps + 1;
      steps += 1;
      if (now() - start > budgetMs) {
        this.lag = 0;
        break;
      }
    }
    if (steps > 0) for (const cb of this.stepListeners) cb();
    return steps;
  }

  /** One physics step; false when MuJoCo found it unstable and reset itself (the sim is then paused). */
  private physicsStep(timeBefore: number, done: number): boolean {
    const timestep = this.model.opt.timestep;
    for (const cb of this.beforeStepListeners) cb();
    this.mj.mj_step(this.model, this.data);
    this.lag -= timestep;
    this.steps += 1;
    // MuJoCo resets data itself on NaN/huge qpos: time falls behind schedule.
    if (this.data.time + timestep / 2 < timeBefore + (done + 1) * timestep) {
      this.isPaused = true;
      this.lag = 0;
      for (const cb of this.unstableListeners) cb();
      return false;
    }
    return true;
  }

  private controlFailed(err: unknown): void {
    this.loop = null;
    this.isPaused = true;
    this.lag = 0;
    for (const cb of this.controlErrorListeners) cb(err);
  }

  onStep(cb: () => void): () => void {
    this.stepListeners.add(cb);
    return () => this.stepListeners.delete(cb);
  }

  /** Called before every physics step (controllers that must run at the physics rate, e.g. the drone pad's attitude hold). */
  onBeforeStep(cb: () => void): () => void {
    this.beforeStepListeners.add(cb);
    return () => this.beforeStepListeners.delete(cb);
  }

  onUnstable(cb: () => void): () => void {
    this.unstableListeners.add(cb);
    return () => this.unstableListeners.delete(cb);
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.gen += 1;
    this.loop = null;
    this.controlErrorListeners.clear();
    this.stepListeners.clear();
    this.unstableListeners.clear();
    this.data.delete();
    this.model.delete();
  }
}
