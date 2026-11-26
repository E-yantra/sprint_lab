/**
 * Runs a compiled board program in Node for `ms` milliseconds of MCU time,
 * against a fixed sensor snapshot (no physics). Resolves with the serial
 * output and how many 1 ms exchanges happened; `stalled` is true when the
 * program stopped letting time move for `stallMs` of wall-clock time.
 */
import { Worker } from 'node:worker_threads';

export interface BoardRun {
  syncs: number;
  serial: string;
  stalled: boolean;
  crash?: string;
  /** Per millisecond (when the run finished): bit n set when pin n (D0..D13, A0..A5) was mostly high. */
  levels?: number[];
}

/** From millisecond `at` on, these pins are driven from outside (bit n = pin n), e.g. a pressed button to GND. */
export interface ExternalInput { at: number; extDrive: number; extLevel: number }

export interface RunOptions {
  stallMs?: number;
  adc?: number[];
  sonar?: number;
  joystick?: number;
  /** BOARD_KIND: 0 Spark (default), 1 bare Uno on a breadboard. */
  boardKind?: number;
  inputs?: ExternalInput[];
}

export function runBoard(wasm: Uint8Array, ms: number, opts: RunOptions = {}): Promise<BoardRun> {
  const worker = new Worker(new URL('./board-worker.mjs', import.meta.url), {
    workerData: {
      wasm,
      ms,
      snapshot: {
        adc: opts.adc ?? [150, 150, 900, 150, 150], sonar: opts.sonar ?? 0.5, joystick: opts.joystick ?? 0,
        boardKind: opts.boardKind ?? 0, inputs: opts.inputs ?? [],
      },
    },
  });
  return new Promise((resolve) => {
    let last: BoardRun = { syncs: 0, serial: '', stalled: false };
    let timer: ReturnType<typeof setTimeout>;
    const finish = (r: BoardRun) => {
      clearTimeout(timer);
      void worker.terminate();
      resolve(r);
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish({ ...last, stalled: true }), opts.stallMs ?? 3000);
    };
    arm();
    worker.on('message', (m: { type: string; syncs: number; serial: string; message?: string; levels?: number[] }) => {
      last = { syncs: m.syncs, serial: m.serial, stalled: false, ...(m.levels ? { levels: m.levels } : {}) };
      if (m.type === 'progress') arm();
      else if (m.type === 'done') finish(last);
      else finish({ ...last, crash: m.message });
    });
    worker.on('error', (e) => finish({ ...last, crash: String(e) }));
  });
}
