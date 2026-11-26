/**
 * What a firmware run needs from the simulated hardware around the MCU: the
 * Spark (spark.ts) or a bare Arduino Uno on a breadboard (uno.ts).
 * The run hands the board the MCU's pin levels every millisecond and asks it
 * for the next sensor snapshot.
 */
import type { Board } from '../exercise/manifest';
import { BOARD_KIND } from './protocol';

export interface BoardInputs {
  /** TLC1543 channels 0..10. */
  adc: number[];
  obstacleLeft: boolean;
  obstacleRight: boolean;
  sonar: number;
  /** Pins driven from outside the MCU (bit n = Arduino pin n) and their levels. */
  extDrive: number;
  extLevel: number;
}

export interface FirmwareBoard {
  /** BOARD_KIND sent in each snapshot. */
  readonly kind: number;
  /** Firmware pin levels (avg over the last ms), or null when no program runs. */
  pins: Float32Array | null;
  /** Noise and per-part spread for one run (the same program gives the same run). */
  seed(seed: number): void;
  /** What the MCU's inputs see now. */
  inputs(): BoardInputs;
}

/** The compiled runtime a board's programs link against (public/vendor/firmware/<runtime>.json). */
export function runtimeOf(board: Board): string {
  return board === 'uno' ? 'spark' : board; // the Uno shares the Spark's ATmega328P runtime
}

export function boardKind(board: Board): number {
  return board === 'uno' ? BOARD_KIND.uno : BOARD_KIND.spark;
}
