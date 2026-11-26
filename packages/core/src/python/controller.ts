/**
 * Python on the workbench: whether it can run on this page, when it loads
 * (at once for a Python exercise, in the background otherwise), Run and Stop
 * of the starter program, and what the editor, terminal and joints panel
 * show meanwhile.
 */
import type { PythonStatus } from '../ui/editor-group';
import type { PythonState, RunResult } from './runtime';

export interface RuntimeLike {
  readonly state: PythonState;
  readonly error: string;
  load(): Promise<void>;
  run(files: Record<string, string>, main: string): Promise<RunResult>;
  stop(): void;
}

export interface PythonView {
  setStatus(status: PythonStatus, detail: string): void;
  output(stream: 'out' | 'err' | 'system', text: string): void;
  showError(file: string, line: number): void;
  setDriving(driving: boolean): void;
}

export interface Program { files: Record<string, string>; main: string }

const STATUS: Record<PythonState, PythonStatus> = {
  idle: 'loading', loading: 'loading', ready: 'ready', running: 'running', stopping: 'stopping', failed: 'failed',
};

export class PythonController {
  constructor(
    private readonly runtime: RuntimeLike | null,
    private readonly view: PythonView,
    private readonly unavailable: string,
  ) {
    this.onState();
  }

  get running(): boolean {
    return this.runtime?.state === 'running' || this.runtime?.state === 'stopping';
  }

  /** Call when the runtime's state changes. */
  onState(): void {
    if (!this.runtime) this.view.setStatus('unavailable', this.unavailable);
    else this.view.setStatus(STATUS[this.runtime.state], this.runtime.error);
  }

  /** A new exercise opened: stop the old program; load Python now if this exercise uses it. */
  exerciseOpened(hasPython: boolean): void {
    this.runtime?.stop();
    if (hasPython) this.preload();
    this.onState();
  }

  preload(): void {
    void this.runtime?.load().catch(() => undefined);
  }

  retry(): void {
    this.preload();
  }

  stop(): void {
    this.runtime?.stop();
  }

  async run(program: Program): Promise<void> {
    const rt = this.runtime;
    if (!rt || rt.state !== 'ready') return;
    this.view.output('system', `▶ Running ${program.main}`);
    this.view.setDriving(true);
    let result: RunResult;
    try {
      result = await rt.run(program.files, program.main);
    } catch (err) {
      this.view.output('err', err instanceof Error ? err.message : String(err));
      return;
    } finally {
      this.view.setDriving(false);
    }
    if (result.error) {
      this.view.output('err', result.error.traceback || `${result.error.type}: ${result.error.message}`);
      if (result.error.file && result.error.line) this.view.showError(result.error.file, result.error.line);
    }
    const end = result.stopped ? 'stopped' : result.ok ? 'finished' : 'ended with an error';
    this.view.output('system', `■ ${program.main} ${end}`);
  }
}
