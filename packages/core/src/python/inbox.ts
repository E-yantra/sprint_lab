/**
 * The page → Python inbox: a ring buffer in a SharedArrayBuffer. The page
 * writes JSON events and the sim time; the Python worker blocks in
 * Atomics.wait until either changes. One writer (the page), one reader (the
 * worker). No imports, enums or parameter properties: Node runs this file
 * by stripping its types (tests/python/node-worker.mjs).
 */

/*
 * JSON has no NaN or infinities, but ROS messages may carry them. Across the
 * bridge they travel as {"$nonfinite": "NaN" | "Infinity" | "-Infinity"}
 * (python/simlab/bridge.py does the same); everything else is plain JSON, and
 * text without them takes the fast path.
 */
const NONFINITE = '$nonfinite';

function isMarker(v: unknown): v is Record<typeof NONFINITE, string> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
    && typeof (v as Record<string, unknown>)[NONFINITE] === 'string' && Object.keys(v).length === 1;
}

/** Parse what Python sent. */
export function parseFromPython(text: string): unknown {
  if (!text.includes(`"${NONFINITE}"`)) return JSON.parse(text);
  return JSON.parse(text, (_key, v: unknown) => (isMarker(v) ? Number(v[NONFINITE]) : v));
}

/** JSON for Python. */
export function stringifyForPython(value: unknown): string {
  const text = JSON.stringify(value);
  // Messages hold no nulls, so "null" means a NaN or infinity was turned into
  // null (or the word is inside a string; the second pass then changes nothing).
  if (!text.includes('null')) return text;
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? { [NONFINITE]: String(v) } : v));
}

export const INBOX_BYTES = 4 * 1024 * 1024;
const HEADER = 32;
/** Int32 slots of the header. */
const SEQ = 0; // bumped on every write, clock change and wake; the reader waits on it
const HEAD = 1; // next byte the writer fills
const TAIL = 2; // next byte the reader reads
const DROPPED = 3; // MQTT messages Python dropped this run: Python adds, the page takes (it survives a terminated worker)
/** Float64 slot (byte 16): the sim time in seconds. */
const TIME_BYTE = 16;

export function createInbox(bytes = INBOX_BYTES): SharedArrayBuffer {
  return new SharedArrayBuffer(HEADER + bytes);
}

class Ring {
  protected readonly ctl: Int32Array;
  protected readonly clock: Float64Array;
  protected readonly data: Uint8Array;
  protected readonly cap: number;

  constructor(sab: SharedArrayBuffer) {
    this.ctl = new Int32Array(sab, 0, 4);
    this.clock = new Float64Array(sab, TIME_BYTE, 1);
    this.data = new Uint8Array(sab, HEADER);
    this.cap = this.data.length;
  }
}

export class InboxWriter extends Ring {
  private readonly encoder = new TextEncoder();

  /** The largest encoded event that fits, when the reader has read everything. */
  get maxEventBytes(): number {
    return this.cap - 5;
  }

  /** The event as the inbox stores it. */
  encode(event: unknown): Uint8Array {
    return this.encoder.encode(stringifyForPython(event));
  }

  /** Append one event; false when it does not fit (the reader is not reading). */
  write(event: unknown): boolean {
    return this.writeBytes(this.encode(event));
  }

  /** Append one encoded event (see encode); false when it does not fit now. */
  writeBytes(bytes: Uint8Array): boolean {
    const head = Atomics.load(this.ctl, HEAD);
    const tail = Atomics.load(this.ctl, TAIL);
    const used = (head - tail + this.cap) % this.cap;
    if (used + 4 + bytes.length >= this.cap) return false;
    const n = bytes.length;
    let p = this.put(head, Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255));
    p = this.put(p, bytes);
    Atomics.store(this.ctl, HEAD, p);
    this.wake();
    return true;
  }

  /** The MQTT messages Python dropped since the last call. */
  takeDropped(): number {
    return Atomics.exchange(this.ctl, DROPPED, 0);
  }

  /** Share the sim time; wakes the reader only when it changed (a paused sim stays quiet). */
  setTime(seconds: number): void {
    if (this.clock[0] === seconds) return;
    this.clock[0] = seconds;
    this.wake();
  }

  /** End the reader's current wait (Stop uses this). */
  wake(): void {
    Atomics.add(this.ctl, SEQ, 1);
    Atomics.notify(this.ctl, SEQ);
  }

  private put(at: number, bytes: Uint8Array): number {
    const first = Math.min(bytes.length, this.cap - at);
    this.data.set(bytes.subarray(0, first), at);
    this.data.set(bytes.subarray(first), 0);
    return (at + bytes.length) % this.cap;
  }
}

export class InboxReader extends Ring {
  private readonly decoder = new TextDecoder();
  private seen = 0;

  /** Every event written since the last drain, oldest first (JSON texts). */
  drain(): string[] {
    const out: string[] = [];
    const head = Atomics.load(this.ctl, HEAD);
    let tail = Atomics.load(this.ctl, TAIL);
    while (tail !== head) {
      const len = this.take(tail, 4);
      const n = len[0] | (len[1] << 8) | (len[2] << 16) | (len[3] << 24);
      tail = (tail + 4) % this.cap;
      out.push(this.decoder.decode(this.take(tail, n)));
      tail = (tail + n) % this.cap;
    }
    Atomics.store(this.ctl, TAIL, tail);
    return out;
  }

  /** Count MQTT messages Python dropped (the page reports them when the run ends). */
  addDropped(n: number): void {
    Atomics.add(this.ctl, DROPPED, n);
  }

  /** The sim time (s) the page wrote last. */
  time(): number {
    return this.clock[0];
  }

  /** Block until the page writes, the clock changes or Stop wakes us (at most `ms`); returns at once if that already happened. */
  wait(ms: number): void {
    const seq = Atomics.load(this.ctl, SEQ);
    if (seq === this.seen) Atomics.wait(this.ctl, SEQ, seq, ms);
    this.seen = Atomics.load(this.ctl, SEQ);
  }

  /** A plain (non-shared) copy: TextDecoder refuses views of shared memory. */
  private take(at: number, n: number): Uint8Array {
    const out = new Uint8Array(n);
    const first = Math.min(n, this.cap - at);
    out.set(this.data.subarray(at, at + first), 0);
    out.set(this.data.subarray(0, n - first), first);
    return out;
  }
}
