/**
 * The Microduck's gamepad, as its runtime maps it (pollen-robotics/microduck 942e58e:
 * pad-map/src/mapper.rs, robotd-params/src/pad_axes.rs, docs/robot/cheatsheet.md). The D-pad picks
 * what the sticks mean; A sits or stands, B picks from the ground; Start taps start (and toggle)
 * the policy, a 1.5 s hold goes home; Select released after 2–4 s rests, held 4 s shuts down.
 * Gamepad, keyboard and the on-screen pad all arrive here as one DuckInput.
 */
import type { DuckRequest, DuckTarget } from '../brains/microduck/brain';

export type DuckButton = 'A' | 'B' | 'X' | 'Y' | 'LB' | 'RB' | 'LT' | 'RT' | 'start' | 'select' | 'home' | 'up' | 'down' | 'left' | 'right';
/** Right and up positive, each -1..1. */
export interface Stick { x: number; y: number }
export interface DuckInput { left: Stick; right: Stick; held: ReadonlySet<DuckButton> }
export type DuckMode = 'drive' | 'head' | 'head_drive' | 'body_pose';

export const NO_INPUT: DuckInput = { left: { x: 0, y: 0 }, right: { x: 0, y: 0 }, held: new Set() };

const DEADZONE = 0.1;
/** [pad_drive] limits. */
const VX: [number, number] = [-0.4, 0.4];
const VY: [number, number] = [-0.3, 0.3];
const VYAW: [number, number] = [-1.0, 1.0];
/** [pad_head]: every head joint's travel at full deflection (the policy limits the real travel). */
const HEAD_MAX = 2.5;
/** [pad_body]. */
const BODY_Z: [number, number] = [-0.025, 0.010];
const BODY_ROLL_MAX = 0.2618;
const HOME_HOLD_S = 1.5;
const REST_S = 2;
const SHUTDOWN_S = 4;
const PAD_LOSS_S = 1;

const clamp = (v: number) => Math.max(-1, Math.min(1, v));
/** AxisBinding::evaluate: the deadzone zeroes small deflections without rescaling the rest. */
const axis = (v: number, invert = false) => (!Number.isFinite(v) || Math.abs(v) < DEADZONE ? 0 : clamp(invert ? -v : v));
/** PadDriveParams::scale: positive deflection × max, negative × |min|. */
const scale = (d: number, [min, max]: [number, number]) => (d >= 0 ? d * max : -d * min);

export function mergeInputs(...inputs: Array<DuckInput | null>): DuckInput {
  const left = { x: 0, y: 0 };
  const right = { x: 0, y: 0 };
  const held = new Set<DuckButton>();
  for (const i of inputs) {
    if (!i) continue;
    left.x += i.left.x;
    left.y += i.left.y;
    right.x += i.right.x;
    right.y += i.right.y;
    for (const b of i.held) held.add(b);
  }
  return { left: { x: clamp(left.x), y: clamp(left.y) }, right: { x: clamp(right.x), y: clamp(right.y) }, held };
}

export class DuckPad {
  private current: DuckMode = 'drive';
  private previous = new Set<DuckButton>();
  private startHeld = 0;
  private homeSent = false;
  private selectHeld = 0;
  private shutdownSent = false;
  private padSeen = false;
  private padGone = 0;
  private lostSent = false;

  get mode(): DuckMode {
    return this.current;
  }

  /** One frame of input; dt in wall-clock seconds (the holds are human input). */
  update(input: DuckInput, dt: number, padConnected: boolean): { target: DuckTarget; requests: DuckRequest[] } {
    const requests: DuckRequest[] = [];
    const held = input.held;
    const pressed = (b: DuckButton) => held.has(b) && !this.previous.has(b);
    const released = (b: DuckButton) => !held.has(b) && this.previous.has(b);

    // Two arrows in one frame resolve in this order, the last winning (mapper.rs).
    for (const [b, m] of [['up', 'head'], ['right', 'head_drive'], ['left', 'drive'], ['down', 'body_pose']] as const) {
      if (pressed(b)) this.current = m;
    }
    if (pressed('A')) requests.push('sit');
    if (pressed('B')) requests.push('ground_pick');

    if (held.has('start')) {
      this.startHeld += dt;
      if (this.startHeld >= HOME_HOLD_S && !this.homeSent) {
        this.homeSent = true;
        this.current = 'drive';
        requests.push('home');
      }
    } else if (released('start')) {
      if (!this.homeSent) requests.push('start');
      this.startHeld = 0;
      this.homeSent = false;
    }

    if (held.has('select')) {
      this.selectHeld += dt;
      if (this.selectHeld >= SHUTDOWN_S && !this.shutdownSent) {
        this.shutdownSent = true;
        requests.push('shutdown');
      }
    } else if (released('select')) {
      if (!this.shutdownSent && this.selectHeld >= REST_S) requests.push('rest');
      this.selectHeld = 0;
      this.shutdownSent = false;
    }

    if (padConnected) {
      this.padSeen = true;
      this.padGone = 0;
      this.lostSent = false;
    } else if (this.padSeen) {
      this.padGone += dt;
      if (this.padGone >= PAD_LOSS_S && !this.lostSent) {
        this.lostSent = true;
        requests.push('pad_lost');
      }
    }

    this.previous = new Set(held);
    return { target: this.target(input), requests };
  }

  reset(): void {
    this.current = 'drive';
    this.previous = new Set();
    this.startHeld = 0;
    this.selectHeld = 0;
    this.homeSent = false;
    this.shutdownSent = false;
  }

  private target({ left: l, right: r }: DuckInput): DuckTarget {
    const still: DuckTarget = { twist: [0, 0, 0], head: [0, 0, 0, 0], body: { z: 0, roll: 0, pitch: 0 }, bodyActive: false };
    switch (this.current) {
      case 'drive':
        return { ...still, twist: [scale(axis(l.y), VX), scale(axis(l.x, true), VY), scale(axis(r.x, true), VYAW)] };
      case 'head':
        return { ...still, head: [axis(r.y) * HEAD_MAX, axis(l.y, true) * HEAD_MAX, axis(l.x, true) * HEAD_MAX, axis(r.x) * HEAD_MAX] };
      case 'head_drive':
        return { ...still, twist: [scale(axis(l.y), VX), 0, scale(axis(l.x, true), VYAW)], head: [0, axis(r.y, true) * HEAD_MAX, axis(r.x, true) * HEAD_MAX, 0] };
      default:
        return {
          ...still,
          bodyActive: true,
          body: { z: scale(axis(l.y), BODY_Z), roll: axis(l.x) * BODY_ROLL_MAX, pitch: 0 },
          head: [0, axis(r.y, true) * HEAD_MAX, axis(r.x, true) * HEAD_MAX, 0],
        };
    }
  }
}
