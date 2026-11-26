/**
 * The Microduck's brain in the simulator: a control loop the sim waits for every 0.02 s of
 * simulation time. It smooths the pad's command as the runtime does (each step
 * cmd += 0.2 × (target − cmd)), runs the power states, and in the policy states lets the ported
 * controller pick and run a network and writes its targets to the servos.
 *
 * Deviation from the robot: it starts in home (torque on, holding the keyframe) because the duck
 * opens on its feet; the real duck powers up limp.
 */
import type { ControlLoop, Sim } from '../../engine/sim';
import { CONTROL_DT, JOINTS } from './constants';
import { Controller, TRAINING, type Label, type Nets, type Tuning } from './controller';
import { readSensors, type BodyPose, type Command } from './observation';
import { powerEvent, RAMP_S, type PowerEvent, type PowerMode } from './power';

export type BrainPolicies = Nets;
export interface DuckTarget { twist: [number, number, number]; head: [number, number, number, number]; body: BodyPose; bodyActive: boolean }
export type DuckRequest = PowerEvent | 'sit' | 'ground_pick' | 'pad_lost';
export interface BrainStatus { mode: PowerMode; driving: Label | null; message: string }

/** cmd_alpha and head_alpha (robotd-params). */
const ALPHA = 0.2;
/** The shutdown sit: the seat's settle time, then a second sitting still (control.rs shutdown_sit_secs). */
const REST_SIT_S = 2 + 1;
/**
 * Servo stiffness in home, where no policy balances the duck: the standby gain Pollen's own
 * simulator uses before a policy takes over (microduck_rl scripts/infer_policy.py). The model's
 * walking gain (kp 0.55) cannot hold the duck up on its own.
 */
const STANDBY_KP = 2.0;
const HOME_MESSAGE = 'Home: press Start to run the policy.';
const POLICY_OFF = 'The policy is off: press Start to run it.';

export class MicroduckBrain implements ControlLoop {
  readonly period: number;
  private readonly home: number[];
  private readonly controller: Controller;
  private mode: PowerMode = 'home';
  private message = HOME_MESSAGE;
  private driving: Label | null = null;
  private target: DuckTarget = { twist: [0, 0, 0], head: [0, 0, 0, 0], body: { z: 0, roll: 0, pitch: 0 }, bodyActive: false };
  private cmd: Command = { twist: [0, 0, 0], head: [0, 0, 0, 0], body: { z: 0, roll: 0, pitch: 0 } };
  private ramp: { from: number[]; t: number } | null = null;
  /** In home while seated: the seat pose held instead of the standing home pose. */
  private seat: number[] | null = null;
  private restLeft = 0;

  /** Why the policy cannot run (no policies could be loaded), or null. */
  private readonly unavailable: string | null;

  /** policies null: the duck only holds home, and Start says opts.unavailable. */
  constructor(private readonly sim: Sim, policies: BrainPolicies | null, opts: { keyframe: string; tuning?: Tuning; unavailable?: string }) {
    const timestep = sim.model.opt.timestep;
    this.period = Math.round(CONTROL_DT / timestep);
    if (this.period < 1 || Math.abs(this.period * timestep - CONTROL_DT) > 1e-9) {
      throw new Error(`The Microduck policies run every 0.02 s: the scene's timestep must divide it (it is ${timestep} s)`);
    }
    const ctrl = sim.keyframeCtrl(opts.keyframe);
    this.home = JOINTS.map((j) => ctrl[j]);
    this.unavailable = policies ? null : (opts.unavailable ?? 'The policies could not be loaded.');
    const never = { run: () => Promise.reject(new Error('no policy loaded')) };
    this.controller = new Controller(policies ?? { walk: never }, this.home, opts.tuning ?? TRAINING);
    this.setMode('home');
  }

  get status(): BrainStatus {
    return { mode: this.mode, driving: this.driving, message: this.message };
  }

  setTarget(t: DuckTarget): void {
    this.target = t;
  }

  request(r: DuckRequest): void {
    if (r === 'sit' || r === 'ground_pick' || r === 'pad_lost') {
      if (this.mode !== 'policy') {
        if (r !== 'pad_lost') this.message = POLICY_OFF;
        return;
      }
      if (r === 'ground_pick') {
        const refused = this.controller.startGroundPick();
        this.message = refused ? `Ground pick refused: ${refused}.` : 'Ground pick.';
        return;
      }
      if (r === 'pad_lost' && this.controller.sitting) return;
      const result = this.controller.sitToggle();
      if (!result.ok) this.message = `Refused: ${result.reason}.`;
      else if (r === 'pad_lost') this.message = 'The gamepad went away: sitting down.';
      else this.message = result.did === 'sit' ? 'Sitting down.' : 'Standing up.';
      return;
    }
    const change = powerEvent(this.mode, r, this.controller.hasNet('sitstand'));
    if (this.unavailable && change.mode === 'policy') {
      this.message = this.unavailable;
      return;
    }
    if (change.controller === 'reset') this.controller.reset();
    else if (change.controller === 'stop_moves') this.controller.stopMoves();
    else if (change.controller === 'forget') this.controller.forget();
    else if (change.controller === 'shutdown_sit') {
      this.controller.beginShutdownSit();
      this.restLeft = REST_SIT_S;
    }
    this.setMode(change.mode);
    this.seat = null;
    this.ramp = null;
    let message = change.message;
    if (change.ramp && this.controller.sitting) {
      // Driving a seated duck straight to the standing pose pushes it over (robotd main.rs): hold the seat,
      // and the next Start hands it back to the sitstand network.
      this.seat = this.jointPositions();
      message = 'Policy off, holding the seat. Press Start to run the policy again.';
    } else if (change.ramp) {
      this.ramp = { from: this.jointPositions(), t: 0 };
    }
    if (change.mode !== 'policy' && change.mode !== 'resting') this.driving = null;
    this.message = message;
  }

  /** After sim.reset(): home at the keyframe, everything about the last run forgotten. */
  reset(): void {
    this.controller.forget();
    this.setMode('home');
    this.ramp = null;
    this.seat = null;
    this.driving = null;
    this.cmd = { twist: [0, 0, 0], head: [0, 0, 0, 0], body: { z: 0, roll: 0, pitch: 0 } };
    this.message = HOME_MESSAGE;
  }

  act(): void | Promise<void> {
    const dt = this.period * this.sim.model.opt.timestep;
    this.smooth();
    if (this.mode === 'home') this.holdHome(dt);
    else if (this.mode === 'policy' || this.mode === 'resting') return this.drive(dt);
  }

  private smooth(): void {
    const t = this.target;
    const c = this.cmd;
    // Leaving body mode snaps the body back to nominal rather than gliding (robotd main.rs).
    this.cmd = {
      twist: c.twist.map((v, i) => v + ALPHA * (t.twist[i] - v)) as Command['twist'],
      head: c.head.map((v, i) => v + ALPHA * (t.head[i] - v)) as Command['head'],
      body: t.bodyActive
        ? { z: c.body.z + ALPHA * (t.body.z - c.body.z), roll: c.body.roll + ALPHA * (t.body.roll - c.body.roll), pitch: c.body.pitch + ALPHA * (t.body.pitch - c.body.pitch) }
        : { z: 0, roll: 0, pitch: 0 },
    };
  }

  private holdHome(dt: number): void {
    let pose = this.seat ?? this.home;
    if (this.ramp) {
      this.ramp.t += dt;
      const u = Math.min(1, this.ramp.t / RAMP_S);
      const from = this.ramp.from;
      pose = this.home.map((h, j) => from[j] + (h - from[j]) * u);
      if (u >= 1) this.ramp = null;
    }
    JOINTS.forEach((j, i) => this.sim.setCtrl(j, pose[i]));
  }

  private async drive(dt: number): Promise<void> {
    const gen = this.sim.generation;
    let step;
    try {
      step = await this.controller.step(readSensors(this.sim), this.cmd, this.target.bodyActive, dt);
    } catch (err) {
      if (gen !== this.sim.generation) return;
      this.request('home');
      this.message = `${err instanceof Error ? err.message : String(err)}. The policy is off.`;
      return;
    }
    if (gen !== this.sim.generation || (this.mode !== 'policy' && this.mode !== 'resting')) return;
    this.driving = step.label;
    JOINTS.forEach((j, i) => this.sim.setCtrl(j, step.targets[i]));
    if (this.mode === 'resting') {
      this.restLeft -= dt;
      if (this.restLeft <= 0) {
        this.controller.forget();
        this.setMode('limp');
        this.driving = null;
        this.message = 'Resting: torque off. Press Start to stand up.';
      }
    }
  }

  private setMode(mode: PowerMode): void {
    this.sim.setServoGain(mode === 'limp' ? 0 : mode === 'home' ? STANDBY_KP : null);
    this.mode = mode;
  }

  private jointPositions(): number[] {
    const q = this.sim.getJoints();
    return JOINTS.map((j) => q[j]);
  }
}
