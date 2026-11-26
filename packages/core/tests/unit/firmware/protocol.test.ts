import { describe, expect, it } from 'vitest';
import {
  cleanLog, decodeOutput, describeCrash, encodeSnapshot, IN_CAPACITY, NUM_PINS, OLED_BYTES, parseDiagnostics, type Snapshot,
} from '../../../src/firmware/protocol';

/** An 'S' message laid out as firmware/spark/src/net.c net_sync() writes it. */
function syncBytes(opts: { pins?: number[]; rgb?: number[]; buzzer?: number; oled?: boolean; serial?: string; mcuTime?: number }): Uint8Array {
  const parts: number[] = [];
  const f32 = (v: number) => parts.push(...new Uint8Array(new Float32Array([v]).buffer));
  for (let p = 0; p < NUM_PINS; p += 1) f32(opts.pins?.[p] ?? 0);
  parts.push(...(opts.rgb ?? new Array(12).fill(0)));
  parts.push(opts.buzzer ?? 0, 0x20);
  if (opts.oled) {
    parts.push(1, 1, 0, 0, 0x7f);
    const fb = new Array(OLED_BYTES).fill(0);
    fb[0] = 0x01;
    parts.push(...fb);
  } else parts.push(0);
  const serial = new TextEncoder().encode(opts.serial ?? '');
  parts.push(serial.length & 0xff, serial.length >> 8, ...serial);
  parts.push(...new Uint8Array(new Float64Array([opts.mcuTime ?? 0]).buffer));
  const payload = Uint8Array.from(parts);
  const msg = new Uint8Array(5 + payload.length);
  msg[0] = 'S'.charCodeAt(0);
  new DataView(msg.buffer).setUint32(1, payload.length, true);
  msg.set(payload, 5);
  return msg;
}

describe('firmware wire format', () => {
  it('decodes the hello and a sync with pins, LEDs, OLED and serial bytes', () => {
    const hello = Uint8Array.from([0x48, 4, 0, 0, 0, 1, 0, 0, 0]);
    const pins = new Array(NUM_PINS).fill(0);
    pins[6] = 0.5;
    pins[14] = 1;
    const sync = syncBytes({ pins, rgb: [255, 0, 0, 0, 255, 0, 0, 0, 255, 1, 2, 3], buzzer: 1, oled: true, serial: 'hi\n', mcuTime: 0.25 });
    const both = new Uint8Array(hello.length + sync.length);
    both.set(hello);
    both.set(sync, hello.length);
    const [h, s] = decodeOutput(both);
    expect(h).toEqual({ kind: 'hello', version: 1 });
    if (s.kind !== 'sync') throw new Error('expected a sync');
    expect(s.pins[6]).toBeCloseTo(0.5);
    expect(s.pins[14]).toBe(1);
    expect([...s.rgb]).toEqual([255, 0, 0, 0, 255, 0, 0, 0, 255, 1, 2, 3]);
    expect(s.buzzer).toBe(1);
    expect(s.oled?.frame[0]).toBe(1);
    expect(s.oled?.flags[3]).toBe(0x7f);
    expect(new TextDecoder().decode(s.serial)).toBe('hi\n');
    expect(s.mcuTime).toBeCloseTo(0.25);
  });

  it('refuses a truncated message', () => {
    const sync = syncBytes({});
    expect(() => decodeOutput(sync.slice(0, sync.length - 3))).toThrow(/truncated/);
  });

  it('encodes a snapshot where net.c recv_snapshot() reads each field', () => {
    const s: Snapshot = {
      time: 1.5, adc: [100, 200, 900, 2000, -5], obstacleLeft: true, obstacleRight: false, sonar: 0.42,
      joystick: 0x10, ir: { kind: 1, address: 0, command: 0x18 }, battery: 7.8, rx: new TextEncoder().encode('f\n'),
      boardKind: 1, extDrive: 0xf0, extLevel: 0x50,
    };
    const buf = new Uint8Array(IN_CAPACITY);
    const n = encodeSnapshot(s, buf);
    const v = new DataView(buf.buffer);
    expect(buf[0]).toBe(0x49);
    expect(v.getUint32(1, true)).toBe(n - 5);
    expect(v.getFloat64(5, true)).toBe(1.5);
    expect([0, 1, 2, 3, 4].map((k) => v.getUint16(13 + k * 2, true))).toEqual([100, 200, 900, 1023, 0]); // clamped to 10 bits
    expect([buf[35], buf[36]]).toEqual([1, 0]);
    expect(v.getFloat32(37, true)).toBeCloseTo(0.42);
    expect([buf[41], buf[42], buf[43], buf[44]]).toEqual([0x10, 1, 0, 0x18]);
    expect(v.getFloat32(45, true)).toBeCloseTo(7.8);
    expect(v.getUint16(49, true)).toBe(2);
    expect(buf[51]).toBe(1); // board kind: Uno
    expect([v.getUint32(52, true), v.getUint32(56, true)]).toEqual([0xf0, 0x50]); // buttons on D4..D7
    expect(new TextDecoder().decode(buf.subarray(60, 62))).toBe('f\n');
  });

  it('refuses a snapshot larger than the buffer', () => {
    const s = { time: 0, adc: [], obstacleLeft: false, obstacleRight: false, sonar: -1, joystick: 0, ir: null, battery: 7.8, rx: new Uint8Array(100) };
    expect(() => encodeSnapshot(s, new Uint8Array(64))).toThrow(/larger/);
  });
});

describe('compiler messages', () => {
  it('finds file, line and severity in clang diagnostics', () => {
    const log = 'main.c:12:5: error: use of undeclared identifier \'x\'\n    x = 1;\n    ^\nlib/a.c:3:1: warning: unused variable\n';
    expect(parseDiagnostics(log)).toEqual([
      { file: 'main.c', line: 12, column: 5, severity: 'error', message: 'use of undeclared identifier \'x\'' },
      { file: 'lib/a.c', line: 3, column: 1, severity: 'warning', message: 'unused variable' },
    ]);
  });

  it('shows the participant their own file names, without driver noise', () => {
    expect(cleanLog('p3/main.c:1:1: error: boom\nError: process exited with code 1.\n\n\n\nmore', 'p3')).toBe('main.c:1:1: error: boom\n\nmore');
  });

  it('explains WebAssembly traps in C terms', () => {
    expect(describeCrash(new Error('memory access out of bounds'))).toMatch(/segmentation fault/);
    expect(describeCrash(new Error('integer divide by zero'))).toMatch(/division by zero/);
    expect(describeCrash('other')).toBe('other');
  });
});
