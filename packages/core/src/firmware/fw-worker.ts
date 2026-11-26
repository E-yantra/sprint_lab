/**
 * Runs one compiled firmware (WebAssembly + WASI) for the page. The program
 * calls host_exchange once per millisecond of MCU time; this worker copies its
 * outputs into shared memory and sleeps (Atomics.wait) until the page has
 * stepped the physics and written the next snapshot. The page owns time: a
 * paused page is a paused MCU, like the desktop simulator's TCP lock-step.
 */
import { describeCrash, LINK, linkViews, STATE, type LinkViews } from './protocol';

export type ToFirmware = { type: 'start'; wasm: Uint8Array; sab: SharedArrayBuffer };
export type FromFirmware =
  | { type: 'stdout'; text: string }
  | { type: 'stderr'; text: string }
  | { type: 'exit'; code: number }
  | { type: 'crash'; message: string };

const ctx = self as unknown as { postMessage(m: FromFirmware): void; onmessage: ((e: MessageEvent<ToFirmware>) => void) | null };

class ProcExit extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
  }
}

/** WASI errno values used below. */
const EBADF = 8;
const ESPIPE = 70;
const ENOSYS = 52;

function run(wasm: Uint8Array, link: LinkViews): void {
  let memory: WebAssembly.Memory | null = null;
  const mem = () => memory!;
  const u8 = () => new Uint8Array(mem().buffer);
  const dv = () => new DataView(mem().buffer);
  const decoders = [new TextDecoder(), new TextDecoder()];
  const write = (fd: number, bytes: Uint8Array) => {
    const text = decoders[fd === 2 ? 1 : 0].decode(bytes, { stream: true });
    if (text) ctx.postMessage({ type: fd === 2 ? 'stderr' : 'stdout', text });
  };
  const wasi: Record<string, (...a: number[]) => number> = {
    proc_exit: (code) => {
      throw new ProcExit(code);
    },
    fd_write: (fd, iovs, n, written) => {
      let total = 0;
      for (let i = 0; i < n; i += 1) {
        const p = dv().getUint32(iovs + i * 8, true);
        const len = dv().getUint32(iovs + i * 8 + 4, true);
        if (fd === 1 || fd === 2) write(fd, u8().slice(p, p + len));
        total += len;
      }
      dv().setUint32(written, total, true);
      return fd === 1 || fd === 2 ? 0 : EBADF;
    },
    fd_read: (_fd, _iovs, _n, read) => {
      dv().setUint32(read, 0, true);
      return 0;
    },
    environ_sizes_get: (count, size) => {
      dv().setUint32(count, 0, true);
      dv().setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    args_sizes_get: (count, size) => {
      dv().setUint32(count, 1, true);
      dv().setUint32(size, 9, true);
      return 0;
    },
    args_get: (argv, buf) => {
      dv().setUint32(argv, buf, true);
      u8().set(new TextEncoder().encode('firmware\0'), buf);
      return 0;
    },
    // Programs keep time with millis()/micros() (virtual MCU time); the wall clock is only a fallback.
    clock_time_get: (_id, _precision, out) => {
      dv().setBigUint64(out, BigInt(Math.round(performance.now() * 1e6)), true);
      return 0;
    },
    random_get: (p, n) => {
      crypto.getRandomValues(u8().subarray(p, p + n));
      return 0;
    },
    fd_prestat_get: () => EBADF,
    fd_prestat_dir_name: () => EBADF,
    fd_fdstat_get: (fd, p) => {
      if (fd > 2) return EBADF;
      u8().fill(0, p, p + 24);
      u8()[p] = 2; // character device
      return 0;
    },
    fd_close: () => 0,
    fd_seek: () => ESPIPE,
  };
  const wasiImports = new Proxy(wasi, { get: (t, k: string) => t[k] ?? (() => ENOSYS) });

  const { ctl } = link;
  const env = {
    host_exchange(outPtr: number, outLen: number, inPtr: number, cap: number): number {
      if (outLen > link.out.length) throw new Error('firmware output larger than the link buffer');
      link.out.set(new Uint8Array(mem().buffer, outPtr, outLen));
      Atomics.store(ctl, LINK.OUT_LEN, outLen);
      Atomics.store(ctl, LINK.STATE, STATE.OUTPUT);
      Atomics.notify(ctl, LINK.STATE);
      for (;;) {
        Atomics.wait(ctl, LINK.STATE, STATE.OUTPUT);
        const state = Atomics.load(ctl, LINK.STATE);
        if (state === STATE.STOP) throw new ProcExit(0);
        if (state === STATE.INPUT) break;
      }
      const n = Atomics.load(ctl, LINK.IN_LEN);
      if (n > cap) throw new Error('snapshot larger than the firmware input buffer');
      new Uint8Array(mem().buffer, inPtr, n).set(link.in.subarray(0, n));
      Atomics.store(ctl, LINK.STATE, STATE.RUNNING);
      return n;
    },
  };

  try {
    const module = new WebAssembly.Module(wasm as BufferSource);
    const instance = new WebAssembly.Instance(module, { wasi_unstable: wasiImports, wasi_snapshot_preview1: wasiImports, env });
    memory = instance.exports.memory as WebAssembly.Memory;
    (instance.exports._start as () => void)();
    ctx.postMessage({ type: 'exit', code: 0 });
  } catch (err) {
    if (err instanceof ProcExit) ctx.postMessage({ type: 'exit', code: err.code });
    else ctx.postMessage({ type: 'crash', message: describeCrash(err) });
  } finally {
    for (const fd of [1, 2]) write(fd, new Uint8Array());
  }
}

ctx.onmessage = (e) => {
  if (e.data.type === 'start') run(e.data.wasm, linkViews(e.data.sab));
};
