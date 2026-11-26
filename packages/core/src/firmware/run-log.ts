/**
 * The run log of a Spark program (eLSI-Sprint Tasks 1 and 2): every
 * 50 ms of simulated time, where the robot is (the simulator's ground truth,
 * as an overhead camera tracking its ArUco marker would see it), the five
 * line-sensor values the program was handed, the motor PWM and direction, and
 * the sonar distance. With the program's serial output and its code, it is
 * what a team submits and what the graders score.
 *
 * Determinism: the log only reads what the run already computed (the
 * snapshot the firmware got, the pins it set, the body pose). It never draws
 * sensor noise of its own, so a logged run is the same run as an unlogged one.
 */
import type { Spark } from './spark';

/** One row every LOG_PERIOD seconds of simulated time. */
export const LOG_PERIOD = 0.05;
export const LOG_COLUMNS = [
  't', 'x', 'y', 'yaw',
  'ir1', 'ir2', 'ir3', 'ir4', 'ir5',
  'pwm_left', 'pwm_right', 'dir_left', 'dir_right', 'sonar',
] as const;
/** Format version of the log and the submission (graders check it). */
export const LOG_VERSION = 1;

/** Arduino pins of the TB6612 (as spark.ts MOTOR_PINS): PWMA = D6, PWMB = D5. */
const PWM_LEFT = 6;
const PWM_RIGHT = 5;

export type LogRow = [number, number, number, number, number, number, number, number, number, number, number, number, number, number];

export class RunLog {
  readonly rows: LogRow[] = [];
  /**
   * With traceAdc (Task 1B): every millisecond, [millis, ir1..ir5]: the raw values the five line
   * sensors gave the program during that millisecond of MCU time (millis() as the program sees it).
   */
  readonly adcTrace: number[][] = [];

  constructor(private readonly traceAdc = false) {}

  private next = 0;
  private serialText = '';
  private readonly decoder = new TextDecoder();

  /** A new run started (Build & Run or Restart): forget the old one. */
  reset(): void {
    this.rows.length = 0;
    this.adcTrace.length = 0;
    this.next = 0;
    this.serialText = '';
  }

  /** Called once per simulated millisecond, after the firmware's outputs for it arrived. */
  sample(time: number, bot: Spark, pins: Float32Array, serial: Uint8Array, mcuTime = time): void {
    if (serial.length) this.serialText += this.decoder.decode(serial, { stream: true });
    if (this.traceAdc && bot.lastReadings) this.adcTrace.push([Math.round(mcuTime * 1000), ...bot.lastReadings.line]);
    if (time + 1e-9 < this.next) return;
    this.next = Math.round(time / LOG_PERIOD + 1) * LOG_PERIOD;
    const p = bot.pose();
    const r = bot.lastReadings;
    const line = r?.line ?? [0, 0, 0, 0, 0];
    const dir = (d: number) => (d > 0 ? 1 : d < 0 ? -1 : 0);
    this.rows.push([
      round(time, 3), round(p.x, 4), round(p.y, 4), round(p.yaw, 2),
      line[0], line[1], line[2], line[3], line[4],
      Math.round(clamp01(pins[PWM_LEFT]) * 255), Math.round(clamp01(pins[PWM_RIGHT]) * 255),
      dir(bot.duty[0]), dir(bot.duty[1]),
      r ? round(r.sonar, 4) : -1,
    ]);
  }

  get serial(): string {
    return this.serialText;
  }

  /** Simulated seconds the log covers. */
  get duration(): number {
    return this.rows.length ? this.rows[this.rows.length - 1][0] : 0;
  }

  csv(): string {
    return `${LOG_COLUMNS.join(',')}\n${this.rows.map((r) => r.join(',')).join('\n')}\n`;
  }
}

function round(v: number, digits: number): number {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
