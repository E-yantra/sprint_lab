/**
 * C programs on the workbench: loading the compiler (at once for a C
 * exercise), Build & Run of the starter, Stop, the board's reset button
 * (Restart), and what the editor, build output, serial monitor and board
 * panel show meanwhile. The C counterpart of src/python/controller.ts.
 */
import type { Sim } from '../engine/sim';
import type { Board } from '../exercise/manifest';
import type { PythonStatus } from '../ui/editor-group';
import type { FromCompiler, ToCompiler } from './cc-worker';
import type { FromFirmware, ToFirmware } from './fw-worker';
import { FirmwareRun, type RunInputs } from './run';
import { LINK_BYTES, parseDiagnostics, type SyncMessage } from './protocol';
import { runtimeOf, type FirmwareBoard } from './board';

export const NEEDS_ISOLATION_C = 'C programs need a secure, cross-origin-isolated page (https:// or http://localhost), '
  + 'like Python. The simulator works without it.';

/** A worker-like object (a real Worker in the browser, a fake in tests). */
export interface Port<In, Out> {
  postMessage(m: In, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<Out>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  terminate(): void;
}

export interface FirmwareView {
  setStatus(status: PythonStatus, detail: string): void;
  /** Build output: the compiler's log and what the build did. */
  build(kind: 'info' | 'ok' | 'error', text: string): void;
  /** Serial monitor: program output (`out`), its stderr and runtime errors (`err`), and system lines (`system`). */
  serial(stream: 'out' | 'err' | 'system', text: string): void;
  showTab(tab: 'build' | 'serial'): void;
  showError(file: string, line: number): void;
  setDriving(driving: boolean): void;
  /** The firmware stopped letting time move (true) or moves again (false). */
  setStuck(stuck: boolean): void;
}

export interface FirmwareDeps {
  createCompiler(): Port<ToCompiler, FromCompiler>;
  createFirmware(): Port<ToFirmware, FromFirmware>;
  /** Folder of wasm-clang (ending in /). */
  clangBase: string;
  /** URL of a compiled runtime (board.ts runtimeOf). */
  runtimeUrl(runtime: string): string;
}

export interface Program { board: Board; files: Record<string, string>; main: string }

/** Watches every run (the run log, the Task 0 checks): told when one starts, then once per simulated ms. */
export interface RunObserver {
  /** A program starts from the top (Build & Run, or Restart): `files` is what was built. */
  started(files: Record<string, string>, main: string): void;
  /** The firmware's outputs for one simulated millisecond (after the board took its pins). */
  sync(m: SyncMessage, board: FirmwareBoard, sim: Sim): void;
  /** The run ended (stopped, finished, crashed, or replaced). */
  ended(): void;
  /** A Build & Run did not build (compile errors, or the compiler failed to load). */
  buildFailed?(): void;
}

type State = 'idle' | 'loading' | 'ready' | 'building' | 'running' | 'failed';

export class FirmwareController {
  private compiler: Port<ToCompiler, FromCompiler> | null = null;
  private state: State = 'idle';
  private error = '';
  private buildId = 0;
  private pendingBuild: { id: number; resolve(r: FromCompiler): void } | null = null;
  private run: { loop: FirmwareRun; worker: Port<ToFirmware, FromFirmware>; sim: Sim; board: FirmwareBoard; wasm: Uint8Array; main: string; files: Record<string, string> } | null = null;
  private observer: RunObserver | null = null;
  private serialIn: number[] = [];
  private irQueue: Array<{ kind: 1 | 2; address: number; command: number }> = [];
  private joystickBits = 0;
  private readonly serialDecoder = new TextDecoder();
  private serialText = '';
  private exerciseHasC = false;

  constructor(private readonly deps: FirmwareDeps | null, private readonly view: FirmwareView, private readonly unavailable: string) {
    this.showStatus();
  }

  /** Watch runs (null: stop watching). */
  setObserver(observer: RunObserver | null): void {
    this.observer = observer;
  }

  get running(): boolean {
    return this.run !== null;
  }

  /** A new exercise opened: stop the old program; load the compiler now if this exercise has C. */
  exerciseOpened(hasC: boolean): void {
    this.stop();
    this.exerciseHasC = hasC;
    if (hasC) this.preload();
    this.showStatus();
  }

  preload(): void {
    if (!this.deps || this.state !== 'idle') return;
    this.state = 'loading';
    this.showStatus();
    const compiler = this.deps.createCompiler();
    this.compiler = compiler;
    compiler.onmessage = (e) => this.onCompiler(e.data);
    compiler.onerror = (e) => this.loadFailed(e.message || 'the compiler worker failed to start');
    compiler.postMessage({ type: 'load', clangBase: this.deps.clangBase });
  }

  retry(): void {
    if (this.state !== 'failed') return;
    this.compiler?.terminate();
    this.compiler = null;
    this.state = 'idle';
    this.preload();
  }

  /** Compile the program, then run it on `board` in `sim` (replacing a running one). */
  async buildAndRun(program: Program, sim: Sim, board: FirmwareBoard): Promise<void> {
    if (!this.compiler || (this.state !== 'ready' && this.state !== 'running')) return;
    this.stop();
    this.state = 'building';
    this.showStatus();
    this.view.showTab('build');
    this.view.build('info', `Building ${program.main} for the ${boardName(program.board)}…`);
    const id = (this.buildId += 1);
    const result = await new Promise<FromCompiler>((resolve) => {
      this.pendingBuild = { id, resolve };
      this.compiler!.postMessage({ type: 'build', id, runtimeUrl: this.deps!.runtimeUrl(runtimeOf(program.board)), files: program.files });
    });
    this.pendingBuild = null;
    if (this.state !== 'building') return; // the exercise changed meanwhile
    this.state = 'ready';
    if (result.type === 'failed') {
      if (result.log) this.view.build('error', result.log);
      this.view.build('error', `✗ Build failed (${result.message}).`);
      const first = parseDiagnostics(result.log).find((d) => d.severity === 'error' && d.file in program.files);
      if (first) this.view.showError(first.file, first.line);
      this.showStatus();
      this.observer?.buildFailed?.();
      return;
    }
    if (result.type !== 'built') return;
    if (result.log) this.view.build('info', result.log);
    this.view.build('ok', `✓ Built ${program.main} (${result.style}, ${(result.wasm.length / 1024).toFixed(0)} KB) in ${(result.ms / 1000).toFixed(1)} s.`);
    this.start(sim, board, result.wasm, program.main, program.files);
  }

  /** The board's reset button: start the same program again from the top (after the sim was reset). */
  restart(): void {
    const r = this.run;
    if (!r) return;
    this.endRun(null);
    this.start(r.sim, r.board, r.wasm, r.main, r.files);
  }

  stop(): void {
    if (this.state === 'building') this.state = 'ready';
    if (this.run) this.endRun('stopped');
    this.showStatus();
  }

  /** Bytes for Serial.read(), e.g. a line typed in the serial monitor. */
  sendSerial(text: string): void {
    for (const b of new TextEncoder().encode(text)) this.serialIn.push(b);
  }

  setJoystick(bits: number): void {
    this.joystickBits = bits & 0x1f;
  }

  pressIr(command: number, repeat = false): void {
    this.irQueue.push({ kind: repeat ? 2 : 1, address: 0x00, command });
  }

  /** Serial output collected since the last call (whole lines and any partial tail). */
  takeSerial(): string {
    const text = this.serialText;
    this.serialText = '';
    return text;
  }

  private start(sim: Sim, board: FirmwareBoard, wasm: Uint8Array, main: string, files: Record<string, string>): void {
    if (!this.deps) return;
    const sab = new SharedArrayBuffer(LINK_BYTES);
    const inputs: RunInputs = {
      joystick: () => this.joystickBits,
      ir: () => this.irQueue.shift() ?? null,
      serial: (max) => new Uint8Array(this.serialIn.splice(0, max)),
    };
    board.seed(1);
    const loop = new FirmwareRun(sab, sim, board, inputs, {
      onSync: (m) => {
        if (m.serial.length) this.serialText += this.serialDecoder.decode(m.serial, { stream: true });
        this.observer?.sync(m, board, sim);
      },
      onStuck: (stuck) => this.view.setStuck(stuck),
    });
    const worker = this.deps.createFirmware();
    worker.onmessage = (e) => this.onFirmware(worker, e.data);
    worker.onerror = (e) => this.onFirmware(worker, { type: 'crash', message: e.message || 'the firmware worker failed' });
    this.run = { loop, worker, sim, board, wasm, main, files };
    this.observer?.started(files, main);
    this.state = 'running';
    sim.setControlLoop(loop);
    worker.postMessage({ type: 'start', wasm: wasm.slice(), sab });
    this.view.showTab('serial');
    this.view.serial('system', `▶ Running ${main}`);
    this.view.setDriving(true);
    this.showStatus();
  }

  private onFirmware(worker: Port<ToFirmware, FromFirmware>, m: FromFirmware): void {
    if (this.run?.worker !== worker) return;
    if (m.type === 'stdout') this.serialText += m.text;
    else if (m.type === 'stderr') this.flushThen('err', m.text);
    else if (m.type === 'exit') this.endRun(m.code === 0 ? 'finished' : `exited with code ${m.code}`);
    else if (m.type === 'crash') {
      this.flushThen('err', `The program crashed: ${m.message}`);
      this.endRun('crashed');
    }
  }

  /** Print pending serial output first, so lines stay in order. */
  private flushThen(stream: 'err' | 'system', text: string): void {
    const pending = this.takeSerial();
    if (pending) this.view.serial('out', pending);
    this.view.serial(stream, text);
  }

  private endRun(how: string | null): void {
    const r = this.run;
    if (!r) return;
    this.run = null;
    r.loop.stop();
    this.observer?.ended();
    if (!r.sim.disposed && r.sim.controlled) r.sim.setControlLoop(null);
    r.worker.terminate();
    r.board.pins = null;
    this.view.setStuck(false);
    this.serialIn = [];
    this.irQueue = [];
    if (this.state === 'running') this.state = 'ready';
    if (how) {
      this.flushThen('system', `■ ${r.main} ${how}`);
      this.view.setDriving(false);
    }
    this.showStatus();
  }

  private onCompiler(m: FromCompiler): void {
    if (m.type === 'loaded') {
      this.state = 'ready';
      this.showStatus();
    } else if (m.type === 'load-failed') this.loadFailed(m.message);
    else if (this.pendingBuild && m.id === this.pendingBuild.id) this.pendingBuild.resolve(m);
  }

  private loadFailed(message: string): void {
    this.state = 'failed';
    this.error = message;
    this.pendingBuild?.resolve({ type: 'failed', id: this.pendingBuild.id, log: '', message });
    this.showStatus();
  }

  private showStatus(): void {
    if (!this.deps) {
      this.view.setStatus('unavailable', this.unavailable);
      return;
    }
    if (!this.exerciseHasC) return;
    const status: Record<State, PythonStatus> = {
      idle: 'loading', loading: 'loading', ready: 'ready', building: 'running', running: 'running', failed: 'failed',
    };
    this.view.setStatus(status[this.state], this.error);
  }
}

export function boardName(board: Board): string {
  if (board === 'spark') return 'Spark (ATmega328P)';
  if (board === 'uno') return 'Arduino Uno (ATmega328P) on a breadboard';
  return board;
}
