/**
 * One run of a compiled program, in lock-step with the physics. It is the
 * sim's control loop (Sim.setControlLoop), called once per simulated
 * millisecond:
 *
 *   1. hand the firmware the sensor snapshot of the state the last
 *      millisecond's physics left (it was waiting for it);
 *   2. wait for its outputs for the next millisecond (pins, LEDs, serial);
 *   3. the sim steps the physics 1 ms with those pins on the motors.
 *
 * Same order as the desktop simulator's TCP link, so time, sensors and motor
 * outputs line up exactly. The wait is a short spin on the shared memory
 * (the firmware needs microseconds per millisecond); a program that takes
 * longer, or never lets time move, is waited for without blocking the page.
 */
import type { ControlLoop, Sim } from '../engine/sim';
import type { FirmwareBoard } from './board';
import { decodeOutput, encodeSnapshot, LINK, linkViews, RX_PER_SYNC, STATE, type LinkViews, type SyncMessage } from './protocol';

/** Spin this long for the firmware before waiting without blocking the page. */
const SPIN_MS = 3;
/** Waiting this long for one millisecond of firmware means it is stuck (the panel says so). */
export const STUCK_MS = 2000;
/** Battery voltage the snapshot reports (two charged 14500 cells). */
const BATTERY_V = 7.8;

export interface RunInputs {
  /** Joystick bits (protocol JOYSTICK). */
  joystick(): number;
  /** The next IR frame to send, if any. */
  ir(): { kind: 1 | 2; address: number; command: number } | null;
  /** Up to `max` bytes of serial input. */
  serial(max: number): Uint8Array;
}

export interface RunEvents {
  /** The firmware's latest outputs (pins, LEDs, OLED, serial), once per simulated millisecond. */
  onSync(m: SyncMessage): void;
  /** true: no millisecond from the firmware for STUCK_MS; false: it moves again. */
  onStuck(stuck: boolean): void;
}

type Atomics2 = typeof Atomics & {
  waitAsync?: (a: Int32Array, i: number, v: number, t?: number) => { async: boolean; value: Promise<string> | string };
};

export class FirmwareRun implements ControlLoop {
  readonly period: number;
  private readonly link: LinkViews;
  /** We hold the firmware's outputs and it waits for a snapshot. */
  private owesSnapshot = false;
  private stopped = false;
  private stuck = false;

  constructor(
    readonly sab: SharedArrayBuffer,
    private readonly sim: Sim,
    private readonly board: FirmwareBoard,
    private readonly inputs: RunInputs,
    private readonly events: RunEvents,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.period = Math.max(1, Math.round(0.001 / sim.model.opt.timestep));
    this.link = linkViews(sab);
  }

  act(): void | Promise<void> {
    if (this.stopped) return undefined;
    if (this.owesSnapshot) this.sendSnapshot();
    const until = this.now() + SPIN_MS;
    do {
      if (this.take()) return undefined;
    } while (this.now() < until);
    return this.waitForOutputs();
  }

  /** End the run: the firmware leaves its wait and exits; a pending act() returns. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.board.pins = null;
    Atomics.store(this.link.ctl, LINK.STATE, STATE.STOP);
    Atomics.notify(this.link.ctl, LINK.STATE);
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  private sendSnapshot(): void {
    const r = this.board.inputs();
    const n = encodeSnapshot({
      time: this.sim.time,
      adc: r.adc,
      obstacleLeft: r.obstacleLeft,
      obstacleRight: r.obstacleRight,
      sonar: r.sonar,
      boardKind: this.board.kind,
      extDrive: r.extDrive,
      extLevel: r.extLevel,
      joystick: this.inputs.joystick(),
      ir: this.inputs.ir(),
      battery: BATTERY_V,
      rx: this.inputs.serial(RX_PER_SYNC),
    }, this.link.in);
    Atomics.store(this.link.ctl, LINK.IN_LEN, n);
    Atomics.store(this.link.ctl, LINK.STATE, STATE.INPUT);
    Atomics.notify(this.link.ctl, LINK.STATE);
    this.owesSnapshot = false;
  }

  /** The firmware's outputs if they are there: apply them and owe it a snapshot. */
  private take(): boolean {
    if (Atomics.load(this.link.ctl, LINK.STATE) !== STATE.OUTPUT) return false;
    const len = Atomics.load(this.link.ctl, LINK.OUT_LEN);
    for (const m of decodeOutput(this.link.out.slice(0, len))) {
      if (m.kind !== 'sync') continue;
      this.board.pins = m.pins;
      this.events.onSync(m);
    }
    this.owesSnapshot = true;
    if (this.stuck) {
      this.stuck = false;
      this.events.onStuck(false);
    }
    return true;
  }

  private async waitForOutputs(): Promise<void> {
    const started = this.now();
    const waitAsync = (Atomics as Atomics2).waitAsync;
    while (!this.stopped) {
      if (this.take()) return;
      if (!this.stuck && this.now() - started > STUCK_MS) {
        this.stuck = true;
        this.events.onStuck(true);
      }
      const state = Atomics.load(this.link.ctl, LINK.STATE);
      if (waitAsync) {
        const w = waitAsync(this.link.ctl, LINK.STATE, state, 100);
        if (w.async) await w.value;
      } else {
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    }
  }
}
