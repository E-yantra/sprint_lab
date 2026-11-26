// Runs one compiled board program in a worker thread (see node-board.ts):
// answers each 1 ms exchange with a fixed snapshot, collects serial output,
// and posts progress so the parent can tell a program that lets time move
// from one that stalls.
import { parentPort, workerData } from 'node:worker_threads';

const { wasm, ms, snapshot } = workerData;
let memory;
const u8 = () => new Uint8Array(memory.buffer);
const dv = () => new DataView(memory.buffer);
let syncs = 0;
let serial = '';
/** Per millisecond: bit n set when pin n's average level over that ms was above 0.5. */
const levels = [];
const dec = new TextDecoder();

function outputSerial(bytes) {
  let i = 0;
  while (i + 5 <= bytes.length) {
    const type = bytes[i];
    const len = bytes[i + 1] | (bytes[i + 2] << 8) | (bytes[i + 3] << 16) | (bytes[i + 4] << 24);
    const p = bytes.subarray(i + 5, i + 5 + len);
    if (type === 0x53) {
      // as protocol.ts decodeSync: pins (20 x f32), rgb (12), buzzer, pcf, oled flag [+ 4 + 1024], serial length + bytes
      let bits = 0;
      for (let k = 0; k < 20; k += 1) if (new DataView(p.buffer, p.byteOffset + k * 4, 4).getFloat32(0, true) > 0.5) bits |= 1 << k;
      levels.push(bits >>> 0);
      let o = 20 * 4 + 12 + 2;
      if (p[o++]) o += 4 + 1024;
      const n = p[o] | (p[o + 1] << 8);
      serial += dec.decode(p.subarray(o + 2, o + 2 + n), { stream: true });
    }
    i += 5 + len;
  }
}

function encode(into) {
  const total = 5 + 55;
  into.fill(0, 0, total);
  const v = new DataView(into.buffer, into.byteOffset, total);
  into[0] = 0x49;
  v.setUint32(1, 55, true);
  v.setFloat64(5, syncs / 1000, true);
  for (let k = 0; k < 11; k += 1) v.setUint16(5 + 8 + k * 2, snapshot.adc[k] ?? 0, true);
  v.setFloat32(5 + 32, snapshot.sonar, true);
  into[5 + 36] = snapshot.joystick ?? 0;
  v.setFloat32(5 + 40, 7.4, true);
  // External inputs (push buttons): the last entry of snapshot.inputs that has started by now.
  let ext = { extDrive: snapshot.extDrive ?? 0, extLevel: snapshot.extLevel ?? 0 };
  for (const e of snapshot.inputs ?? []) if (e.at <= syncs) ext = e;
  into[5 + 46] = snapshot.boardKind ?? 0;
  v.setUint32(5 + 47, (ext.extDrive ?? 0) >>> 0, true);
  v.setUint32(5 + 51, (ext.extLevel ?? 0) >>> 0, true);
  return total;
}

const wasi = new Proxy({
  proc_exit: (code) => { throw new Error(`exit ${code}`); },
  fd_write: (fd, iovs, n, written) => {
    let total = 0;
    for (let i = 0; i < n; i += 1) total += dv().getUint32(iovs + i * 8 + 4, true);
    dv().setUint32(written, total, true);
    return 0;
  },
  fd_read: (_fd, _iovs, _n, read) => { dv().setUint32(read, 0, true); return 0; },
  environ_sizes_get: (c, s) => { dv().setUint32(c, 0, true); dv().setUint32(s, 0, true); return 0; },
  environ_get: () => 0,
  args_sizes_get: (c, s) => { dv().setUint32(c, 1, true); dv().setUint32(s, 9, true); return 0; },
  args_get: (argv, buf) => { dv().setUint32(argv, buf, true); u8().set(new TextEncoder().encode('firmware\0'), buf); return 0; },
  clock_time_get: (_i, _p, out) => { dv().setBigUint64(out, 0n, true); return 0; },
  random_get: () => 0,
  fd_prestat_get: () => 8,
  fd_prestat_dir_name: () => 8,
  fd_fdstat_get: (fd, p) => { u8().fill(0, p, p + 24); u8()[p] = 2; return fd > 2 ? 8 : 0; },
  fd_close: () => 0,
  fd_seek: () => 70,
}, { get: (t, k) => t[k] ?? (() => 52) });

const env = {
  host_exchange(outPtr, outLen, inPtr, cap) {
    outputSerial(u8().slice(outPtr, outPtr + outLen));
    syncs += 1;
    if (syncs % 50 === 0) parentPort.postMessage({ type: 'progress', syncs, serial });
    if (syncs > ms) {
      parentPort.postMessage({ type: 'done', syncs, serial, levels });
      throw new Error('done');
    }
    return encode(new Uint8Array(memory.buffer, inPtr, cap));
  },
};

const { instance } = await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi, wasi_unstable: wasi, env });
memory = instance.exports.memory;
try {
  instance.exports._start();
} catch (e) {
  if (e.message !== 'done') parentPort.postMessage({ type: 'crash', message: String(e), syncs, serial });
}
