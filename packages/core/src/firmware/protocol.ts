/**
 * The firmware <-> host wire format (firmware/spark/src/net.c), and the
 * shared memory the firmware worker and the page exchange it through.
 *
 * Every 1 ms of virtual MCU time the firmware sends one message with its
 * outputs ('H' hello once, then 'S' sync) and blocks until the host has
 * stepped the physics by 1 ms and answered with a sensor snapshot ('I').
 * Same bytes as the desktop simulator's TCP link, so the C runtime is shared.
 */

/** Pins the firmware reports, Arduino numbering: D0..D13, A0..A5. */
export const NUM_PINS = 20;
/** WS2812B LEDs on the Spark. */
export const NUM_LEDS = 4;
export const OLED_BYTES = 1024;
/** Serial bytes handed to the firmware per millisecond at most (115200 baud is ~11.5 bytes/ms). */
export const RX_PER_SYNC = 64;
/** Joystick bits on the PCF8574 (as the desktop panel sends them). */
export const JOYSTICK = { up: 0x01, right: 0x02, left: 0x04, down: 0x08, center: 0x10 } as const;
export type JoystickKey = keyof typeof JOYSTICK;
/** The kit's 21-key NEC remote (address 0x00): label -> command. */
export const IR_KEYS: Array<[string, number]> = [
  ['CH-', 0x45], ['CH', 0x46], ['CH+', 0x47], ['|<<', 0x44], ['>>|', 0x40], ['>||', 0x43],
  ['-', 0x07], ['+', 0x15], ['EQ', 0x09], ['0', 0x16], ['100+', 0x19], ['200+', 0x0d],
  ['1', 0x0c], ['2', 0x18], ['3', 0x5e], ['4', 0x08], ['5', 0x1c], ['6', 0x5a], ['7', 0x42], ['8', 0x52], ['9', 0x4a],
];

export interface SyncMessage {
  kind: 'sync';
  /** Average level of each pin over the last ms (0..1; PWM pins give their duty). */
  pins: Float32Array;
  /** 4 x RGB. */
  rgb: Uint8Array;
  buzzer: number;
  /** The PCF8574's output latch. */
  pcf: number;
  /** A new OLED frame (SSD1306 page layout: 8 pages x 128 columns), or null. */
  oled: { flags: Uint8Array; frame: Uint8Array } | null;
  serial: Uint8Array;
  /** MCU time in seconds. */
  mcuTime: number;
}
export type FirmwareMessage = { kind: 'hello'; version: number } | SyncMessage;

/** Decode the messages in one exchange's output bytes. */
export function decodeOutput(bytes: Uint8Array): FirmwareMessage[] {
  const out: FirmwareMessage[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 0;
  while (i + 5 <= bytes.length) {
    const type = String.fromCharCode(bytes[i]);
    const len = view.getUint32(i + 1, true);
    const start = i + 5;
    if (start + len > bytes.length) throw new Error('firmware sent a truncated message');
    if (type === 'H') out.push({ kind: 'hello', version: bytes[start] });
    else if (type === 'S') out.push(decodeSync(bytes.subarray(start, start + len)));
    i = start + len;
  }
  return out;
}

function decodeSync(p: Uint8Array): SyncMessage {
  const v = new DataView(p.buffer, p.byteOffset, p.byteLength);
  let i = 0;
  const pins = new Float32Array(NUM_PINS);
  for (let k = 0; k < NUM_PINS; k += 1, i += 4) pins[k] = v.getFloat32(i, true);
  const rgb = p.slice(i, i + NUM_LEDS * 3);
  i += NUM_LEDS * 3;
  const buzzer = p[i];
  const pcf = p[i + 1];
  i += 2;
  let oled: SyncMessage['oled'] = null;
  if (p[i++]) {
    oled = { flags: p.slice(i, i + 4), frame: p.slice(i + 4, i + 4 + OLED_BYTES) };
    i += 4 + OLED_BYTES;
  }
  const n = v.getUint16(i, true);
  i += 2;
  const serial = p.slice(i, i + n);
  i += n;
  const mcuTime = i + 8 <= p.length ? v.getFloat64(i, true) : 0;
  return { kind: 'sync', pins, rgb, buzzer, pcf, oled, serial, mcuTime };
}

export interface Snapshot {
  time: number;
  /** TLC1543 channels 0..10 (0..1023): 0..4 are the line sensors, 10 the battery divider. */
  adc: number[];
  obstacleLeft: boolean;
  obstacleRight: boolean;
  /** Metres to the nearest echo, or -1 when nothing is in range. */
  sonar: number;
  joystick: number;
  /** An IR remote frame to start sending now (1 = key, 2 = repeat code), or null. */
  ir: { kind: 1 | 2; address: number; command: number } | null;
  battery: number;
  rx: Uint8Array;
  /** Which board the MCU sits on (BOARD_KIND); default the Spark. */
  boardKind?: number;
  /** Bit n: something outside the MCU drives pin n (Arduino numbering, D0..D13 = 0..13, A0..A5 = 14..19). */
  extDrive?: number;
  /** Bit n: the level it drives pin n to. */
  extLevel?: number;
}

/** board_kind in the snapshot (firmware sim_internal.h). */
export const BOARD_KIND = { spark: 0, uno: 1 } as const;

const SNAPSHOT_BYTES = 55;

/** The 'I' message for one snapshot, written at `into` (returns its length). */
export function encodeSnapshot(s: Snapshot, into: Uint8Array): number {
  const total = 5 + SNAPSHOT_BYTES + s.rx.length;
  if (total > into.length) throw new Error('snapshot larger than the firmware input buffer');
  into.fill(0, 0, total);
  const v = new DataView(into.buffer, into.byteOffset, total);
  into[0] = 0x49; // 'I'
  v.setUint32(1, SNAPSHOT_BYTES + s.rx.length, true);
  const o = 5;
  v.setFloat64(o, s.time, true);
  for (let k = 0; k < 11; k += 1) v.setUint16(o + 8 + k * 2, Math.max(0, Math.min(1023, Math.round(s.adc[k] ?? 0))), true);
  into[o + 30] = s.obstacleLeft ? 1 : 0;
  into[o + 31] = s.obstacleRight ? 1 : 0;
  v.setFloat32(o + 32, s.sonar, true);
  into[o + 36] = s.joystick & 0x1f;
  if (s.ir) {
    into[o + 37] = s.ir.kind;
    into[o + 38] = s.ir.address & 0xff;
    into[o + 39] = s.ir.command & 0xff;
  }
  v.setFloat32(o + 40, s.battery, true);
  v.setUint16(o + 44, s.rx.length, true);
  into[o + 46] = s.boardKind ?? BOARD_KIND.spark;
  v.setUint32(o + 47, (s.extDrive ?? 0) >>> 0, true);
  v.setUint32(o + 51, (s.extLevel ?? 0) >>> 0, true);
  into.set(s.rx, o + SNAPSHOT_BYTES);
  return total;
}

/**
 * Shared memory between the page and the firmware worker: four Int32 control
 * slots, then the firmware's output bytes, then the host's input bytes.
 */
export const LINK = {
  /** One of the STATE values below. */
  STATE: 0,
  OUT_LEN: 1,
  IN_LEN: 2,
} as const;
export const STATE = {
  /** The firmware is computing its next millisecond. */
  RUNNING: 0,
  /** The firmware wrote its outputs and waits for the host. */
  OUTPUT: 1,
  /** The host wrote a snapshot; the firmware may go on. */
  INPUT: 2,
  /** The host wants the firmware to end. */
  STOP: 3,
} as const;
const HEADER = 64;
export const OUT_CAPACITY = 16384;
export const IN_CAPACITY = 70016;
export const LINK_BYTES = HEADER + OUT_CAPACITY + IN_CAPACITY;

export interface LinkViews { ctl: Int32Array; out: Uint8Array; in: Uint8Array }

export function linkViews(sab: SharedArrayBuffer): LinkViews {
  return {
    ctl: new Int32Array(sab, 0, 4),
    out: new Uint8Array(sab, HEADER, OUT_CAPACITY),
    in: new Uint8Array(sab, HEADER + OUT_CAPACITY, IN_CAPACITY),
  };
}

/** Line from the compiler (`main.c:12:5: error: …`) -> where and what. */
export interface Diagnostic { file: string; line: number; column: number; severity: 'error' | 'warning' | 'note'; message: string }

export function parseDiagnostics(text: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const m of text.matchAll(/^([^\s:][^:\n]*):(\d+):(\d+): (error|warning|note): (.*)$/gm)) {
    out.push({ file: m[1], line: Number(m[2]), column: Number(m[3]), severity: m[4] as Diagnostic['severity'], message: m[5] });
  }
  return out;
}

/** A WebAssembly trap in words a C programmer recognises. */
export function describeCrash(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/out of bounds/i.test(msg)) return `${msg} (a pointer or array index outside memory, like a segmentation fault)`;
  if (/unreachable/i.test(msg)) return `${msg} (the program hit undefined behaviour or abort())`;
  if (/call stack|too much recursion/i.test(msg)) return `${msg} (stack overflow: recursion too deep?)`;
  if (/divide by zero|integer overflow/i.test(msg)) return `${msg} (integer division by zero)`;
  return msg;
}

/** Diagnostics as the participant should read them: their own file names, no driver noise. */
export function cleanLog(text: string, folder: string): string {
  return text.split(`${folder}/`).join('')
    .replace(/^(Error: )?process exited with code \d+\.\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
