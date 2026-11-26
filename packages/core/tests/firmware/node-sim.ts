/**
 * A whole Spark run in Node, without a browser: the exercise's scene and
 * arena, the sketch compiled with the in-browser compiler (node-clang.ts), and
 * the firmware running in lock-step with the physics, 1 ms at a time, in the
 * same order as the browser (src/firmware/run.ts): the firmware's outputs for
 * a millisecond -> the motors -> one physics step -> the sensor snapshot it
 * reads next. The run is logged exactly as the portal logs it (RunLog), so the
 * result is the submission a team would download (tests and graders use it).
 */
import { unzlibSync } from 'fflate';
import { loadMujocoOnce, type MainModule } from '../../src/engine/mujoco';
import type { Sim } from '../../src/engine/sim';
import { loadExerciseFromUrl } from '../../src/exercise/loader';
import { Session } from '../../src/session';
import { Spark, parseArena, type Floor } from '../../src/firmware/spark';
import { decodeOutput, encodeSnapshot, IN_CAPACITY } from '../../src/firmware/protocol';
import { RunLog } from '../../src/firmware/run-log';
import { buildSubmission, type Submission } from '../../src/firmware/submission';
import { publicFetch, TEST_ORIGIN } from '../helpers';
import type { FirmwareCompiler } from '../../src/firmware/compile';

const decoder = new TextDecoder();

/** Decode an 8-bit, non-interlaced PNG (grey, RGB, palette or RGBA) to RGBA. */
export function decodePng(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let i = 8;
  let width = 0;
  let height = 0;
  let type = 0;
  let palette: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (i < png.length) {
    const len = view.getUint32(i);
    const kind = decoder.decode(png.subarray(i + 4, i + 8));
    const data = png.subarray(i + 8, i + 8 + len);
    if (kind === 'IHDR') {
      width = view.getUint32(i + 8);
      height = view.getUint32(i + 12);
      const depth = data[8];
      type = data[9];
      if (depth !== 8 || data[12] !== 0) throw new Error('decodePng: only 8-bit non-interlaced PNGs');
    } else if (kind === 'PLTE') palette = data;
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    i += 12 + len;
  }
  const joined = new Uint8Array(idat.reduce((n, d) => n + d.length, 0));
  let o = 0;
  for (const d of idat) {
    joined.set(d, o);
    o += d.length;
  }
  const raw = unzlibSync(joined);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels) throw new Error(`decodePng: colour type ${type}`);
  const stride = width * channels;
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = out.subarray(y * stride, (y + 1) * stride);
    const up = y > 0 ? out.subarray((y - 1) * stride, y * stride) : new Uint8Array(stride);
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? row[x - channels] : 0;
      const b = up[x];
      const c = x >= channels ? up[x - channels] : 0;
      let v = src[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[x] = v & 0xff;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let p = 0; p < width * height; p += 1) {
    if (type === 3) {
      const k = out[p] * 3;
      rgba.set([palette![k], palette![k + 1], palette![k + 2], 255], p * 4);
    } else if (type === 2) rgba.set([out[p * 3], out[p * 3 + 1], out[p * 3 + 2], 255], p * 4);
    else if (type === 6) rgba.set(out.subarray(p * 4, p * 4 + 4), p * 4);
    else {
      const g = out[p * channels];
      rgba.set([g, g, g, type === 4 ? out[p * 2 + 1] : 255], p * 4);
    }
  }
  return { width, height, rgba };
}

/** The floor the line sensors read, as decodeFloor() builds it in the browser (red channel). */
export function floorFromPng(arena: ReturnType<typeof parseArena>, png: Uint8Array | null): Floor {
  if (!png) return { size: arena.floorSize, width: 1, height: 1, pixels: new Float32Array([arena.floorValue]) };
  const { width, height, rgba } = decodePng(png);
  const pixels = new Float32Array(width * height);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = rgba[i * 4] / 255;
  return { size: arena.floorSize, width, height, pixels };
}

/** A minimal WASI for the firmware (as tests/firmware/board-worker.mjs). */
function wasi(memory: () => WebAssembly.Memory): Record<string, (...a: number[]) => number> {
  const dv = () => new DataView(memory().buffer);
  const u8 = () => new Uint8Array(memory().buffer);
  const table: Record<string, (...a: number[]) => number> = {
    proc_exit: (code) => {
      throw new Error(`exit ${code}`);
    },
    fd_write: (_fd, iovs, n, written) => {
      let total = 0;
      for (let k = 0; k < n; k += 1) total += dv().getUint32(iovs + k * 8 + 4, true);
      dv().setUint32(written, total, true);
      return 0;
    },
    fd_read: (_fd, _iovs, _n, read) => {
      dv().setUint32(read, 0, true);
      return 0;
    },
    environ_sizes_get: (c, s) => {
      dv().setUint32(c, 0, true);
      dv().setUint32(s, 0, true);
      return 0;
    },
    environ_get: () => 0,
    args_sizes_get: (c, s) => {
      dv().setUint32(c, 1, true);
      dv().setUint32(s, 9, true);
      return 0;
    },
    args_get: (argv, buf) => {
      dv().setUint32(argv, buf, true);
      u8().set(new TextEncoder().encode('firmware\0'), buf);
      return 0;
    },
    clock_time_get: (_i, _p, out) => {
      dv().setBigUint64(out, 0n, true);
      return 0;
    },
    random_get: () => 0,
    fd_prestat_get: () => 8,
    fd_prestat_dir_name: () => 8,
    fd_fdstat_get: (fd, p) => {
      u8().fill(0, p, p + 24);
      u8()[p] = 2;
      return fd > 2 ? 8 : 0;
    },
    fd_close: () => 0,
    fd_seek: () => 70,
  };
  return new Proxy(table, { get: (t, k: string) => t[k] ?? (() => 52) });
}

export interface NodeRun {
  sim: Sim;
  bot: Spark;
  log: RunLog;
  /** Everything the program printed. */
  serial: string;
  /** Simulated milliseconds run. */
  ms: number;
  crash?: string;
  submission: Submission;
}

let mujoco: MainModule | null = null;

/**
 * Run `files` (main: the sketch) on exercise `id` (e.g. spark/03-task1a-figure-eight) for
 * `seconds` of simulated time, from the arena's start pose, with sensor seed 1 (as the portal).
 */
export async function runOnExercise(compiler: FirmwareCompiler, id: string, files: Record<string, string>, seconds: number, opts: { main?: string; task?: string; teamId?: string } = {}): Promise<NodeRun> {
  mujoco ??= await loadMujocoOnce();
  const exercise = await loadExerciseFromUrl(`${TEST_ORIGIN}exercises/${id}/`, publicFetch);
  const fw = exercise.parsed.manifest.firmware;
  if (!fw || fw.board !== 'spark') throw new Error(`${id} is not a Spark exercise`);
  const sim = new Session(mujoco).activate(exercise).sim;
  const arenaJson = fw.arena ? JSON.parse(decoder.decode(exercise.files.get(fw.arena))) : { floorSize: [4, 4], floorImage: null, floorValue: 0.9 };
  const arena = parseArena(arenaJson);
  const floor = floorFromPng(arena, arena.floorImage ? exercise.files.get(arena.floorImage) ?? null : null);
  const bot = new Spark(mujoco, sim, floor);
  bot.autodrive = fw.autodrive ?? null;
  sim.onBeforeStep(() => bot.applyMotors());
  sim.reset();
  bot.seed(1);
  const main = opts.main ?? 'main.ino';
  const { wasm } = await compiler.build(files);
  const log = new RunLog();
  const limit = Math.round(seconds * 1000);
  let ms = 0;
  let serial = '';
  let memory: WebAssembly.Memory;
  const env = {
    host_exchange(outPtr: number, outLen: number, inPtr: number, cap: number): number {
      const out = new Uint8Array(memory.buffer).slice(outPtr, outPtr + outLen);
      for (const m of decodeOutput(out)) {
        if (m.kind !== 'sync') continue;
        bot.pins = m.pins;
        serial += decoder.decode(m.serial, { stream: true });
        log.sample(sim.time, bot, m.pins, m.serial, m.mcuTime);
      }
      if (ms >= limit) throw new Error('run done');
      // One physics step (exactly one: the lag carries less than a step).
      const before = sim.stepCount;
      while (sim.stepCount === before) sim.advance(0.0005, Infinity);
      ms += 1;
      const r = bot.inputs();
      return encodeSnapshot({
        time: sim.time, adc: r.adc, obstacleLeft: r.obstacleLeft, obstacleRight: r.obstacleRight, sonar: r.sonar,
        joystick: 0, ir: null, battery: 7.8, rx: new Uint8Array(), boardKind: bot.kind, extDrive: r.extDrive, extLevel: r.extLevel,
      }, new Uint8Array(memory.buffer, inPtr, Math.min(cap, IN_CAPACITY)));
    },
  };
  const { instance } = (await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi(() => memory), wasi_unstable: wasi(() => memory), env })) as unknown as WebAssembly.WebAssemblyInstantiatedSource;
  memory = instance.exports.memory as WebAssembly.Memory;
  let crash: string | undefined;
  try {
    (instance.exports._start as () => void)();
  } catch (e) {
    if ((e as Error).message !== 'run done') crash = String(e);
  }
  const submission = await buildSubmission({
    task: opts.task ?? fw.submission ?? 'task_test', teamId: opts.teamId ?? 'TEST', exercise: id, arena: arena.name ?? '', main, code: files,
  }, log);
  return { sim, bot, log, serial, ms, crash, submission };
}
