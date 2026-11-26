/**
 * Python in tests: the app's worker code (src/python/worker-core.ts) in a
 * Node worker thread, the Pyodide files the app serves (public/vendor/pyodide/)
 * and a real Graph. The test drives the sim clock.
 */
import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import type { MainModule } from '../../src/engine/mujoco';
import type { Sim } from '../../src/engine/sim';
import { toRosTime } from '../../src/ros/clock';
import { controllerLayout } from '../../src/ros/config';
import { MqttBroker } from '../../src/mqtt/broker';
import { Graph } from '../../src/ros/graph';
import { attachSimRos } from '../../src/ros/sim-ros';
import { PythonRuntime, type RunResult, type RuntimeOptions, type WorkerLike } from '../../src/python/runtime';
import { formatLog, type LogLike } from '../../src/ui/log-format';
import { loadExerciseFromUrl } from '../../src/exercise/loader';
import { openExercise, publicFetch, repoPath, testInterfaces, TEST_ORIGIN } from '../helpers';

export const PY_ASSETS = {
  indexURL: `${repoPath('public/vendor/pyodide')}/`,
  libraryURL: repoPath('public/vendor/python/simlab.zip'),
  interfacesURL: repoPath('public/vendor/ros/interfaces.json'),
};

export function nodeWorker(): WorkerLike {
  if (!existsSync(`${PY_ASSETS.indexURL}pyodide.asm.wasm`)) {
    throw new Error('public/vendor/pyodide/ is missing: run npm install (scripts/sync-pyodide.mjs)');
  }
  const worker = new Worker(new URL('./node-worker.mjs', import.meta.url));
  const like: WorkerLike = {
    postMessage: (m) => worker.postMessage(m),
    terminate: () => { void worker.terminate(); },
    onmessage: null,
    onerror: null,
  };
  worker.on('message', (data: unknown) => like.onmessage?.({ data }));
  worker.on('error', (err: Error) => like.onerror?.({ message: err.message }));
  return like;
}

export interface Line { stream: string; text: string }

export class PyHarness {
  readonly lines: Line[] = [];
  /** Output messages received from the worker (one may carry many lines). */
  messages = 0;
  readonly runtime: PythonRuntime;
  readonly broker = new MqttBroker();
  /** Sim time (s). */
  time = 0;
  /** Sim seconds per wall second (1 = real time, 0 = paused). */
  speed = 1;
  /** Called after every clock step (e.g. to step a Sim). */
  onTick: (dt: number) => void = () => undefined;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(readonly graph: Graph = new Graph(testInterfaces()), options: Pick<RuntimeOptions, 'stopGraceMs'> = {}) {
    graph.now = () => toRosTime(this.time);
    const consoleNode = graph.addNode('_test_console', '/', 'test');
    graph.createSubscription(consoleNode, '/rosout', 'rcl_interfaces/msg/Log', (log) => {
      this.lines.push({ stream: 'log', text: formatLog(log as unknown as LogLike).text });
    });
    this.runtime = new PythonRuntime({
      createWorker: nodeWorker,
      assets: PY_ASSETS,
      graph,
      broker: this.broker,
      output: (stream, text) => {
        this.messages += 1;
        for (const line of text.split('\n')) this.lines.push({ stream, text: line });
      },
      ...options,
    });
  }

  async start(): Promise<void> {
    this.timer = setInterval(() => this.advance(0.01 * this.speed), 10);
    await this.runtime.load();
  }

  advance(dt: number): void {
    if (dt > 0) {
      this.time += dt;
      this.onTick(dt);
    }
    this.runtime.tick(this.time);
  }

  setTime(t: number): void {
    this.time = t;
    this.runtime.tick(t);
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.runtime.dispose();
  }

  /** Run a program (main.py plus extra files) to its end; output collects in `lines`. */
  run(code: string, files: Record<string, string> = {}): Promise<RunResult> {
    this.lines.length = 0;
    return this.runtime.run({ 'main.py': code, ...files }, 'main.py');
  }

  /** Run a program that must succeed; returns its stdout lines. */
  async exec(code: string, files: Record<string, string> = {}): Promise<string[]> {
    const result = await this.run(code, files);
    if (!result.ok) throw new Error(`Python failed:\n${result.error?.traceback ?? JSON.stringify(result)}\n${this.text()}`);
    return this.lines.filter((l) => l.stream === 'out').map((l) => l.text);
  }

  text(stream?: string): string {
    return this.lines.filter((l) => !stream || l.stream === stream).map((l) => l.text).join('\n');
  }

  async waitFor(what: string | (() => boolean), ms = 10_000): Promise<void> {
    const ok = typeof what === 'string' ? () => this.text().includes(what) : what;
    const end = Date.now() + ms;
    while (!ok()) {
      if (Date.now() > end) {
        throw new Error(`Timed out waiting for ${typeof what === 'string' ? JSON.stringify(what) : 'a condition'}. Output:\n${this.text()}`);
      }
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  /** Press Stop and wait for the program to end. */
  stop(running: Promise<RunResult>): Promise<RunResult> {
    this.runtime.stop();
    return running;
  }
}

/** A harness whose clock is a real Sim, with the simulator's ROS nodes (controllers, /clock, /joint_states). */
export async function simHarness(mj: MainModule, exerciseId: string): Promise<{ py: PyHarness; sim: Sim; dispose(): void }> {
  const sim = await openExercise(mj, exerciseId);
  const py = new PyHarness(new Graph(testInterfaces()));
  const simRos = attachSimRos(py.graph, sim, controllerLayout(sim), { reset: () => sim.reset() });
  py.onTick = (dt) => {
    sim.advance(dt);
    simRos.tick();
    py.time = sim.time;
  };
  return {
    py,
    sim,
    dispose: () => {
      py.dispose();
      simRos.dispose();
      sim.dispose();
    },
  };
}

export interface StarterRun {
  py: PyHarness;
  sim: Sim;
  result: RunResult;
  /** Joint positions when Run was pressed. */
  start: Record<string, number>;
}

/**
 * Run exercise `id`'s Python starter, as the page's Run does, until `simSeconds`
 * of sim time pass from Run (then press Stop) or it ends; `inspect` sees the
 * outcome. `during` runs checks against the running program first.
 */
export async function runStarter(
  mj: MainModule,
  id: string,
  simSeconds: number,
  inspect: (run: StarterRun) => void,
  during?: (py: PyHarness) => Promise<void>,
): Promise<void> {
  const h = await simHarness(mj, id);
  try {
    await h.py.start();
    const loaded = await loadExerciseFromUrl(`${TEST_ORIGIN}exercises/${id}/`, publicFetch);
    const python = loaded.parsed.manifest.python!;
    const decode = (b: Uint8Array | undefined) => new TextDecoder().decode(b);
    const files = Object.fromEntries([python.starter, ...python.files].map((p) => [p, decode(loaded.files.get(p))]));
    const start = h.sim.getJoints();
    const t0 = h.sim.time;
    let ended = false;
    const running = h.py.runtime.run(files, python.starter);
    void running.then(() => { ended = true; });
    await during?.(h.py);
    await h.py.waitFor(() => h.sim.time >= t0 + simSeconds || ended, 30_000);
    const result = ended ? await running : await h.py.stop(running);
    inspect({ py: h.py, sim: h.sim, result, start });
  } finally {
    h.dispose();
  }
}
