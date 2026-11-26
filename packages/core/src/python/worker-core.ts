/**
 * The Python worker: boots Pyodide, gives Python its `_simlab` bridge module
 * (send, poll, sim_time) and runs programs on request. Shared by the browser
 * worker (worker.ts) and the Node test worker (tests/python/node-worker.mjs),
 * which runs this file by stripping its types: use only erasable TypeScript
 * (no enums or parameter properties) and import with explicit .ts extensions.
 */
import { InboxReader } from './inbox.ts';

export interface BootMessage {
  kind: 'boot';
  inbox: SharedArrayBuffer;
  interrupt: SharedArrayBuffer;
  indexURL: string;
  libraryURL: string;
  interfacesURL: string;
}
export interface RunMessage { kind: 'run'; files: Record<string, string>; main: string }
export interface PythonError { type: string; message: string; traceback: string; file?: string; line?: number }
export interface RunResult { ok: boolean; stopped: boolean; forced?: boolean; error?: PythonError }
export type WorkerMessage =
  | { kind: 'ready' }
  | { kind: 'failed'; error: string }
  | { kind: 'out'; stream: 'out' | 'err'; text: string }
  | { kind: 'bridge'; json: string }
  | { kind: 'done'; result: RunResult }
  /** Pyodide itself broke (e.g. a JavaScript stack overflow): this worker is unusable. */
  | { kind: 'fatal'; error: string };

interface PyResult { toJs(options: { dict_converter: typeof Object.fromEntries }): unknown; destroy(): void }
/** The parts of the Pyodide API the worker uses. */
export interface Pyodide {
  setInterruptBuffer(buffer: Uint8Array): void;
  setStdout(options: { batched(text: string): void }): void;
  setStderr(options: { batched(text: string): void }): void;
  registerJsModule(name: string, module: object): void;
  unpackArchive(buffer: Uint8Array, format: string, options: { extractDir: string }): void;
  loadPackagesFromImports(code: string, options: { messageCallback(msg: string): void; errorCallback(msg: string): void }): Promise<unknown>;
  runPython(code: string): unknown;
  pyimport(name: string): { run(main: string): PyResult };
  FS: { mkdirTree(path: string): void; writeFile(path: string, data: string | Uint8Array): void; unlink(path: string): void };
}
export type LoadPyodide = (options: { indexURL: string }) => Promise<Pyodide>;
export type FetchBytes = (url: string) => Promise<Uint8Array>;
export interface WorkerPort {
  post(message: WorkerMessage): void;
  listen(handler: (message: BootMessage | RunMessage) => void): void;
}

const LIB = '/simlab/lib';
const HOME = '/home/pyodide';
const describe = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Groups program output lines into fewer messages (a print loop would
 * otherwise post one per line). A line after a quiet spell (50 ms) goes out
 * at once; lines in a fast burst are grouped and flushed at 500 lines, after
 * 50 ms, and whenever the program waits, talks to the page or ends. Plain fields, no
 * parameter properties (Node strips this file's types).
 */
class OutputBatch {
  private readonly port: WorkerPort;
  private stream: 'out' | 'err' = 'out';
  private lines: string[] = [];
  private last = 0;

  constructor(port: WorkerPort) {
    this.port = port;
  }

  write(stream: 'out' | 'err', line: string): void {
    if (this.lines.length > 0 && stream !== this.stream) this.flush();
    this.stream = stream;
    this.lines.push(line);
    if (this.lines.length >= 500 || Date.now() - this.last >= 50) this.flush();
  }

  flush(): void {
    if (this.lines.length === 0) return;
    this.last = Date.now();
    this.port.post({ kind: 'out', stream: this.stream, text: this.lines.join('\n') });
    this.lines = [];
  }
}

/** True once Pyodide has fatally failed: it then refuses to run anything. */
function broken(p: Pyodide): boolean {
  try {
    p.runPython('0');
    return false;
  } catch {
    return true;
  }
}

export function startWorker(port: WorkerPort, loadPyodide: LoadPyodide, fetchBytes: FetchBytes): void {
  let py: Pyodide | null = null;
  const output = new OutputBatch(port);
  let written: string[] = [];

  const boot = async (msg: BootMessage): Promise<Pyodide> => {
    const [library, interfaces, p] = await Promise.all([
      fetchBytes(msg.libraryURL), fetchBytes(msg.interfacesURL), loadPyodide({ indexURL: msg.indexURL }),
    ]);
    p.setInterruptBuffer(new Uint8Array(msg.interrupt));
    p.setStdout({ batched: (text) => output.write('out', text) });
    p.setStderr({ batched: (text) => output.write('err', text) });
    p.FS.mkdirTree(LIB);
    p.unpackArchive(library, 'zip', { extractDir: LIB });
    p.FS.writeFile(`${LIB}/simlab/interfaces.json`, interfaces);
    const inbox = new InboxReader(msg.inbox);
    p.registerJsModule('_simlab', {
      send: (json: string) => {
        output.flush();
        port.post({ kind: 'bridge', json });
      },
      poll: (ms: number) => {
        output.flush();
        let events = inbox.drain();
        if (events.length === 0 && ms > 0) {
          inbox.wait(ms);
          events = inbox.drain();
        }
        return `[${events.join(',')}]`;
      },
      sim_time: () => inbox.time(),
      /** MQTT messages a client dropped: counted in shared memory, so a forced stop keeps the count. */
      dropped: (n: number) => inbox.addDropped(n),
      /** Send buffered program output now (the runtime's periodic signal calls this, even in a busy loop). */
      flush: () => output.flush(),
      /** Block until the page writes, the clock ticks or Stop wakes us (at most ms); used by time.sleep. */
      wait: (ms: number) => {
        output.flush();
        inbox.wait(ms);
      },
    });
    p.runPython(`import sys\nsys.path.insert(0, '${LIB}')`);
    return p;
  };

  const run = async (p: Pyodide, msg: RunMessage): Promise<RunResult> => {
    for (const path of written) {
      try {
        p.FS.unlink(`${HOME}/${path}`);
      } catch {
        // already gone
      }
    }
    written = Object.keys(msg.files);
    for (const [path, text] of Object.entries(msg.files)) {
      const full = `${HOME}/${path}`;
      p.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
      p.FS.writeFile(full, text);
    }
    const problems: string[] = [];
    const code = Object.values(msg.files).join('\n');
    // Messages store fixed number arrays as numpy arrays, as rosidl does.
    const imports = /\b(rclpy|\w+_msgs)\b/.test(code) ? `${code}\nimport numpy` : code;
    await p.loadPackagesFromImports(imports, {
      messageCallback: () => undefined,
      errorCallback: (m) => problems.push(m),
    });
    if (problems.length > 0) {
      const message = problems.join('\n');
      return { ok: false, stopped: false, error: { type: 'ImportError', message, traceback: `ImportError: ${message}` } };
    }
    const result = p.pyimport('simlab.runner').run(msg.main);
    try {
      return result.toJs({ dict_converter: Object.fromEntries }) as RunResult;
    } finally {
      result.destroy();
    }
  };

  port.listen((msg) => {
    if (msg.kind === 'boot') {
      boot(msg).then(
        (p) => {
          py = p;
          port.post({ kind: 'ready' });
        },
        (err: unknown) => port.post({ kind: 'failed', error: describe(err) }),
      );
    } else if (msg.kind === 'run' && py) {
      const p = py;
      run(p, msg).then(
        (result) => {
          output.flush();
          port.post({ kind: 'done', result });
        },
        (err: unknown) => {
          output.flush();
          if (broken(p)) port.post({ kind: 'fatal', error: describe(err) });
          // Stop landed before the program started (e.g. while Pyodide scanned its imports).
          else if (describe(err).includes('KeyboardInterrupt')) port.post({ kind: 'done', result: { ok: true, stopped: true } });
          else port.post({ kind: 'done', result: { ok: false, stopped: false, error: { type: 'Error', message: describe(err), traceback: describe(err) } } });
        },
      );
    }
  });
}
