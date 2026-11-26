/**
 * The Microduck's skill logic, ported from the runtime's controller (pollen-robotics/microduck,
 * robotd/src/control.rs at 942e58e, Apache-2.0): per control step, advance the skill windows,
 * re-encode the command for the active skill, pick the network (ground pick > sit/rise >
 * stand-by-magnitude > walk), run it, and turn its action into joint targets.
 *
 * Left out, because the simulator has no use for them: servo gains (the XML servos have one gain),
 * battery-voltage compensation, configurable one-shot skills (kicks, roulade) and recurrent state.
 */
import type { PolicyLike } from '../../policy/policy';
import { ACTION_LEN, HEAD_JOINTS, STANDING_THRESHOLD } from './constants';
import { buildObservation, type Command, type Sensors } from './observation';

export type Net = 'walk' | 'stand' | 'sitstand' | 'ground_pick';
export type Nets = { walk: PolicyLike } & Partial<Record<'stand' | 'sitstand' | 'ground_pick', PolicyLike>>;

export interface Tuning { actionScale: number; standingActionScale: number; headLowpass: number | null; legsLowpass: number | null }
/** Training's conditions, which the simulation reproduces: actions applied whole, unfiltered. */
export const TRAINING: Tuning = { actionScale: 1, standingActionScale: 1, headLowpass: null, legsLowpass: null };
/** The runtime's defaults on the real robot (control.rs Tuning::default). */
export const ROBOT: Tuning = { actionScale: 0.9, standingActionScale: 1, headLowpass: 0.5, legsLowpass: 0.7 };

export interface Skills { groundPickPeriod: number; groundPickEndPhase: number; groundPickActionScale: number; sitstandRiseS: number; sitstandRampS: number }
export const SKILLS: Skills = { groundPickPeriod: 4.0, groundPickEndPhase: 0.7, groundPickActionScale: 1.0, sitstandRiseS: 1.0, sitstandRampS: 2.0 };

export type Label = 'walk' | 'stand' | 'ground_pick' | 'sit' | 'rise';
export interface Step { targets: number[]; label: Label; net: Net }

type Sit = { kind: 'up' } | { kind: 'sitting' } | { kind: 'rising'; remaining: number };

const magnitude = (t: readonly number[]) => Math.hypot(t[0], t[1], t[2]);

export class Controller {
  private last = new Float32Array(ACTION_LEN);
  private previous: number[] | null = null;
  private groundPick: number | null = null;
  private sit: Sit = { kind: 'up' };
  private sitSettle = 0;
  private lastNet: Net | null = null;

  constructor(
    private readonly nets: Nets,
    private readonly home: readonly number[],
    private readonly tuning: Tuning = TRAINING,
    private readonly skills: Skills = SKILLS,
    private readonly standingThreshold = STANDING_THRESHOLD,
  ) {}

  get busy(): boolean {
    return this.groundPick !== null || this.sit.kind === 'rising';
  }

  get sitting(): boolean {
    return this.sit.kind === 'sitting';
  }

  get driving(): Net | null {
    return this.lastNet;
  }

  get lastAction(): Float32Array {
    return this.last;
  }

  hasNet(net: Net): boolean {
    return this.nets[net] !== undefined;
  }

  /** Feedback state back to zero, for a policy switched on again. */
  reset(): void {
    this.last = new Float32Array(ACTION_LEN);
    this.previous = null;
  }

  /** The policy was stopped on purpose: end any move, keep the seat (a rise cut short counts as standing). */
  stopMoves(): void {
    this.groundPick = null;
    this.sitSettle = 0;
    if (this.sit.kind === 'rising') this.sit = { kind: 'up' };
  }

  /** Torque went away: forget the seat, the move and the feedback state. */
  forget(): void {
    this.reset();
    this.groundPick = null;
    this.sit = { kind: 'up' };
    this.sitSettle = 0;
    this.lastNet = null;
  }

  /** The shutdown sit: the sitstand network holds the seat (posture flag 1). */
  beginShutdownSit(): void {
    this.sit = { kind: 'sitting' };
  }

  private moveBlocked(): string | null {
    if (this.groundPick !== null) return 'a ground pick is running';
    if (this.sit.kind === 'sitting') return 'the robot is sitting — stand it up first';
    if (this.sit.kind === 'rising') return 'the robot is standing up';
    return null;
  }

  startGroundPick(): string | null {
    if (!this.nets.ground_pick) return 'no ground-pick policy loaded';
    const blocked = this.moveBlocked();
    if (blocked) return blocked;
    this.groundPick = 0;
    return null;
  }

  sitToggle(): { ok: true; did: 'sit' | 'stand' } | { ok: false; reason: string } {
    if (this.groundPick !== null) return { ok: false, reason: 'a ground pick is running' };
    switch (this.sit.kind) {
      case 'up':
        if (!this.nets.sitstand) return { ok: false, reason: 'no sitstand policy loaded' };
        this.sit = { kind: 'sitting' };
        this.sitSettle = this.skills.sitstandRampS;
        return { ok: true, did: 'sit' };
      case 'sitting':
        if (this.sitSettle > 0) return { ok: false, reason: 'still sitting down' };
        this.sit = { kind: 'rising', remaining: this.skills.sitstandRiseS };
        return { ok: true, did: 'stand' };
      default:
        return { ok: false, reason: 'already standing up' };
    }
  }

  private willStand(twistMagnitude: number): boolean {
    return this.nets.stand !== undefined && twistMagnitude <= this.standingThreshold;
  }

  async step(s: Sensors, command: Command, bodyActive: boolean, dt: number): Promise<Step> {
    if (this.sit.kind === 'rising' && this.sit.remaining <= 0) this.sit = { kind: 'up' };

    let net: Net;
    let label: Label;
    let effective: Command;
    if (this.groundPick !== null) {
      // Phase in the twist slots; head and body zero-padded, as the training env's zero_command_padding.
      const angle = 2 * Math.PI * this.groundPick;
      effective = { twist: [Math.cos(angle), Math.sin(angle), 0], head: [0, 0, 0, 0], body: { z: 0, roll: 0, pitch: 0 } };
      [net, label] = ['ground_pick', 'ground_pick'];
    } else if (this.sit.kind === 'sitting') {
      // The posture flag rides the twist vx slot: 1 = sit; head and body stay live.
      effective = { ...command, twist: [1, 0, 0] };
      [net, label] = ['sitstand', 'sit'];
    } else if (this.sit.kind === 'rising') {
      effective = { ...command, twist: [0, 0, 0] };
      [net, label] = ['sitstand', 'rise'];
    } else {
      effective = bodyActive ? { ...command, twist: [0, 0, 0] } : command;
      const standing = this.willStand(magnitude(effective.twist)) || (bodyActive && this.nets.stand !== undefined);
      [net, label] = standing ? ['stand', 'stand'] : ['walk', 'walk'];
    }

    const obs = buildObservation(s, this.home, this.last, effective);
    const action = await this.nets[net]!.run(obs);
    if (!action.every(Number.isFinite)) throw new Error(`The ${net.replace('_', ' ')} policy gave a non-finite action`);
    this.last = Float32Array.from(action);
    this.lastNet = net;

    const scale = net === 'ground_pick' ? this.skills.groundPickActionScale
      : net === 'sitstand' ? 1
        : net === 'stand' ? this.tuning.standingActionScale
          : this.tuning.actionScale;
    const targets = this.home.map((h, j) => h + scale * this.last[j]);
    if (this.previous) {
      const prev = this.previous;
      const { headLowpass: head, legsLowpass: legs } = this.tuning;
      targets.forEach((t, j) => {
        const alpha = HEAD_JOINTS.includes(j) ? head : legs;
        if (alpha !== null) targets[j] = alpha * t + (1 - alpha) * prev[j];
      });
    }
    this.previous = targets;

    // Advance the windows after the step that used them, as the runtime does.
    if (this.groundPick !== null) {
      this.groundPick += dt / this.skills.groundPickPeriod;
      if (this.groundPick >= this.skills.groundPickEndPhase) this.groundPick = null;
    }
    if (this.sit.kind === 'rising') this.sit = { kind: 'rising', remaining: this.sit.remaining - dt };
    this.sitSettle = Math.max(0, this.sitSettle - dt);
    return { targets, label, net };
  }
}
