/**
 * Runs participants' Python in a Web Worker (Pyodide) next to the simulator.
 * load() starts the worker and Python once; run() runs a program and
 * resolves when it ends; stop() raises KeyboardInterrupt and, if the program
 * has not ended after a grace period, terminates the worker and starts a
 * fresh one. tick() shares the sim time with Python every frame.
 */
import type { MqttBroker } from '../mqtt/broker';
import type { Graph } from '../ros/graph';
import type { PythonAssets } from './assets';
import { PythonHost, type BridgeOp, type InboxEvent } from './host';
import { createInbox, INBOX_BYTES, InboxWriter, parseFromPython } from './inbox';
import type { RunResult, WorkerMessage } from './worker-core';

export type { PythonError, RunResult } from './worker-core';
export type PythonState = 'idle' | 'loading' | 'ready' | 'running' | 'stopping' | 'failed';
export const FORCED = 'Python was stopped forcibly';
/** SIGUSR1: the runner's handler flushes buffered output, so prints show up even inside a busy loop. */
const FLUSH_SIGNAL = 10;
const FLUSH_EVERY_MS = 100;

export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

export interface RuntimeOptions {
  createWorker(): WorkerLike;
  assets: PythonAssets;
  graph: Graph;
  /** The page's MQTT broker, for Python's paho-mqtt. */
  broker?: MqttBroker;
  /** Program output (stdout, stderr) and runtime notices. */
  output(stream: 'out' | 'err' | 'system', text: string): void;
  onState?(state: PythonState): void;
  /** How long Stop waits for KeyboardInterrupt before terminating the worker (ms). */
  stopGraceMs?: number;
}

export class PythonRuntime {
  private current: PythonState = 'idle';
  private failure = '';
  private worker: WorkerLike | null = null;
  private inbox: InboxWriter | null = null;
  private interrupt: Uint8Array | null = null;
  private booting: Promise<void> | null = null;
  private bootWaiter: { resolve(): void; reject(err: Error): void } | null = null;
  private busy = false;
  /** Stop was pressed while a run waited for Python to load: that run must not start. */
  private cancelled = false;
  private finish: ((result: RunResult) => void) | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  /** Events that did not fit in the inbox; retried every frame (topic messages are dropped instead). */
  private backlog: Uint8Array[] = [];
  /** A too-big message has been reported in this run. */
  private toldTooBig = false;
  private time = 0;
  private mqttDropped = 0;
  private readonly host: PythonHost;

  constructor(private readonly opts: RuntimeOptions) {
    this.host = new PythonHost(opts.graph, (event) => this.deliver(event), (text) => opts.output('err', text), opts.broker ?? null,
      (text) => opts.output('system', text));
  }

  get state(): PythonState {
    return this.current;
  }

  /** Why loading failed (state 'failed'). */
  get error(): string {
    return this.failure;
  }

  /** Start the worker and Python (once); resolves when ready, rejects if loading fails (load() again retries). */
  load(): Promise<void> {
    this.booting ??= this.boot();
    return this.booting;
  }

  async run(files: Record<string, string>, main: string): Promise<RunResult> {
    if (this.busy) throw new Error('A Python program is already running');
    this.busy = true;
    this.cancelled = false;
    try {
      await this.load();
    } catch (err) {
      this.busy = false;
      throw err;
    }
    if (this.cancelled) {
      this.busy = false;
      return { ok: true, stopped: true };
    }
    this.interrupt![0] = 0;
    this.setState('running');
    this.mqttDropped = 0;
    this.toldTooBig = false;
    const interrupt = this.interrupt!;
    // Never overwrite a pending Stop (2): only nudge when nothing is pending.
    this.flushTimer = setInterval(() => Atomics.compareExchange(interrupt, 0, 0, FLUSH_SIGNAL), FLUSH_EVERY_MS);
    return new Promise((resolve) => {
      this.finish = resolve;
      this.worker!.postMessage({ kind: 'run', files, main });
    });
  }

  stop(): void {
    if (this.busy && !this.finish) {
      this.cancelled = true; // the run is still waiting for Python to load
      return;
    }
    if (this.current !== 'running') return;
    this.setState('stopping');
    this.interrupt![0] = 2; // SIGINT: Python raises KeyboardInterrupt
    this.inbox!.wake(); // end a wait in the inbox now
    this.stopTimer = setTimeout(() => this.forceStop(), this.opts.stopGraceMs ?? 1000);
  }

  tick(simTime: number): void {
    this.time = simTime;
    this.inbox?.setTime(simTime);
    this.flush();
  }

  /** Shut Python down: a running program ends as stopped, a pending load is rejected. */
  dispose(): void {
    if (this.stopTimer) clearTimeout(this.stopTimer);
    this.stopTimer = null;
    this.teardown();
    this.booting = null;
    const loading = this.bootWaiter;
    this.bootWaiter = null;
    loading?.reject(new Error('Python was shut down'));
    if (this.finish) this.complete({ ok: true, stopped: true });
    else this.setState('idle');
  }

  private boot(): Promise<void> {
    this.setState('loading');
    this.failure = '';
    const inbox = createInbox();
    this.inbox = new InboxWriter(inbox);
    this.inbox.setTime(this.time);
    const interrupt = new SharedArrayBuffer(1);
    this.interrupt = new Uint8Array(interrupt);
    this.backlog = [];
    const worker = this.opts.createWorker();
    this.worker = worker;
    worker.onmessage = (e) => this.onMessage(worker, e.data as WorkerMessage);
    worker.onerror = (e) => this.onCrash(worker, e.message ?? 'The Python worker crashed');
    const { indexURL, libraryURL, interfacesURL } = this.opts.assets;
    worker.postMessage({ kind: 'boot', inbox, interrupt, indexURL, libraryURL, interfacesURL });
    return new Promise((resolve, reject) => {
      this.bootWaiter = { resolve, reject };
    });
  }

  private onMessage(worker: WorkerLike, msg: WorkerMessage): void {
    if (worker !== this.worker) return; // a terminated worker's last words
    switch (msg.kind) {
      case 'ready':
        this.setState('ready');
        this.bootWaiter?.resolve();
        this.bootWaiter = null;
        break;
      case 'failed':
        this.fail(msg.error);
        break;
      case 'out':
        this.opts.output(msg.stream, msg.text);
        break;
      case 'bridge': {
        let op: BridgeOp;
        try {
          op = parseFromPython(msg.json) as BridgeOp;
        } catch {
          this.opts.output('err', 'Python sent a value the page cannot read');
          return;
        }
        this.host.handle(op);
        break;
      }
      case 'done':
        this.complete(msg.result);
        break;
      case 'fatal':
        this.onCrash(worker, `Python crashed (${msg.error}). Restarting Python…`);
        break;
    }
  }

  private fail(error: string): void {
    this.teardown();
    this.failure = error;
    this.booting = null;
    this.setState('failed');
    this.bootWaiter?.reject(new Error(error));
    this.bootWaiter = null;
  }

  private onCrash(worker: WorkerLike, message: string): void {
    if (worker !== this.worker) return;
    if (this.current === 'loading') {
      this.fail(message);
      return;
    }
    this.opts.output('err', message.startsWith('Python crashed') ? message : `The Python worker crashed: ${message}`);
    this.teardown();
    this.booting = null;
    this.complete({ ok: false, stopped: false, error: { type: 'Crash', message, traceback: message } });
    void this.load().catch(() => undefined);
  }

  private forceStop(): void {
    this.stopTimer = null;
    if (!this.finish) return;
    this.opts.output('system', FORCED);
    this.teardown();
    this.booting = null;
    this.complete({ ok: true, stopped: true, forced: true });
    void this.load().catch(() => undefined); // a fresh worker for the next run
  }

  private complete(result: RunResult): void {
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.flushTimer = null;
    // A program that catches KeyboardInterrupt and ends normally was still stopped.
    if (this.current === 'stopping') result = { ...result, stopped: true };
    if (this.stopTimer) clearTimeout(this.stopTimer);
    this.stopTimer = null;
    this.host.endRun();
    const dropped = this.mqttDropped + (this.inbox?.takeDropped() ?? 0);
    this.mqttDropped = 0;
    this.toldTooBig = false;
    if (dropped > 0) this.opts.output('system', `Python could not keep up: ${dropped} MQTT messages were dropped (the oldest unread)`);
    const finish = this.finish;
    this.finish = null;
    this.busy = false;
    this.setState(this.worker ? 'ready' : 'idle');
    finish?.(result);
  }

  private teardown(): void {
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.flushTimer = null;
    this.worker?.terminate();
    this.worker = null;
    this.mqttDropped += this.inbox?.takeDropped() ?? 0; // the count outlives the worker (shared memory)
    this.inbox = null;
    this.backlog = [];
  }

  private deliver(event: InboxEvent): void {
    if (!this.inbox) return;
    const bytes = this.inbox.encode(event);
    if (bytes.length > this.inbox.maxEventBytes) {
      this.tooBig(event, bytes.length);
      return;
    }
    if (this.backlog.length === 0 && this.inbox.writeBytes(bytes)) return;
    if (event.t === 'msg') return; // a full queue drops topic messages, as ROS does
    if (event.t === 'mqtt') {
      this.mqttDropped += 1; // a QoS 0 subscriber that cannot keep up loses messages
      return;
    }
    this.backlog.push(bytes);
  }

  /** An event that can never fit the inbox: answers become errors, so nothing waits forever; messages are dropped. */
  private tooBig(event: InboxEvent, bytes: number): void {
    const size = `${(bytes / 1e6).toFixed(1)} MB`;
    const limit = `Python takes at most ${INBOX_BYTES / 1024 / 1024} MiB at once.`;
    switch (event.t) {
      case 'reply':
        this.deliver({ t: 'reply', id: event.id, ok: false, error: { type: 'BridgeError', message: `The answer is ${size}: ${limit}` } });
        break;
      case 'res':
        this.deliver({ t: 'res', call: event.call, ok: false, error: `The response is ${size}: ${limit}` });
        break;
      case 'req':
        this.host.handle({ op: 'respond', call: event.call, error: `The request is ${size}: ${limit}` });
        break;
      default:
        if (this.toldTooBig) return;
        this.toldTooBig = true;
        this.opts.output('system', `A ${size} message was dropped: ${limit}`);
    }
  }

  private flush(): void {
    while (this.inbox && this.backlog.length > 0 && this.inbox.writeBytes(this.backlog[0])) this.backlog.shift();
  }

  private setState(state: PythonState): void {
    if (state === this.current) return;
    this.current = state;
    this.opts.onState?.(state);
  }
}
