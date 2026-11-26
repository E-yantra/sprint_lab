import { describe, expect, it, vi } from 'vitest';
import { LINK, LINK_BYTES, linkViews, NUM_PINS, STATE } from '../../../src/firmware/protocol';
import { FirmwareRun } from '../../../src/firmware/run';
import type { FirmwareBoard } from '../../../src/firmware/board';
import type { Sim } from '../../../src/engine/sim';

/** The firmware's side of the link, played by the test: write outputs, then wait for the host. */
function fakeFirmware(sab: SharedArrayBuffer) {
  const link = linkViews(sab);
  return {
    link,
    send(pins: number[], serial = '') {
      const payload: number[] = [];
      for (let p = 0; p < NUM_PINS; p += 1) payload.push(...new Uint8Array(new Float32Array([pins[p] ?? 0]).buffer));
      payload.push(...new Array(12).fill(0), 0, 0, 0);
      const bytes = new TextEncoder().encode(serial);
      payload.push(bytes.length, 0, ...bytes, ...new Array(8).fill(0));
      link.out[0] = 0x53;
      new DataView(link.out.buffer, link.out.byteOffset).setUint32(1, payload.length, true);
      link.out.set(payload, 5);
      Atomics.store(link.ctl, LINK.OUT_LEN, 5 + payload.length);
      Atomics.store(link.ctl, LINK.STATE, STATE.OUTPUT);
    },
    state: () => Atomics.load(link.ctl, LINK.STATE),
    snapshotTime: () => new DataView(link.in.buffer, link.in.byteOffset).getFloat64(5, true),
  };
}

function setup() {
  const sab = new SharedArrayBuffer(LINK_BYTES);
  const sim = { time: 0.004, model: { opt: { timestep: 0.001 } } } as unknown as Sim;
  const board = {
    kind: 1,
    pins: null as Float32Array | null,
    seed: () => undefined,
    inputs: () => ({ adc: [1, 2, 3, 4, 5, 0, 0, 0, 0, 0, 0], obstacleLeft: false, obstacleRight: true, sonar: 0.3, extDrive: 0x30, extLevel: 0x10 }),
  };
  const onSync = vi.fn();
  const onStuck = vi.fn();
  let clock = 0;
  const run = new FirmwareRun(sab, sim, board as FirmwareBoard, {
    joystick: () => 0,
    ir: () => null,
    serial: () => new Uint8Array(),
  }, { onSync, onStuck }, () => (clock += 1));
  return { run, fw: fakeFirmware(sab), board, onSync };
}

describe('FirmwareRun (lock-step with the physics)', () => {
  it('runs once per millisecond of physics', () => {
    expect(setup().run.period).toBe(1);
  });

  it('takes the firmware outputs, then owes it the snapshot of the state after the physics step', async () => {
    const { run, fw, board, onSync } = setup();
    const pins = new Array(NUM_PINS).fill(0);
    pins[6] = 0.75;
    fw.send(pins, 'x');
    expect(run.act()).toBeUndefined(); // outputs were there: no waiting
    expect(board.pins?.[6]).toBeCloseTo(0.75);
    expect(onSync).toHaveBeenCalledOnce();
    expect(fw.state()).toBe(STATE.OUTPUT); // the snapshot is not sent before the physics step

    const next = run.act(); // after the step: the snapshot goes, then we wait for the next ms
    expect(fw.state()).toBe(STATE.INPUT);
    expect(fw.snapshotTime()).toBeCloseTo(0.004);
    const snap = new DataView(fw.link.in.buffer, fw.link.in.byteOffset);
    expect(fw.link.in[5 + 46]).toBe(1); // the board's kind
    expect([snap.getUint32(5 + 47, true), snap.getUint32(5 + 51, true)]).toEqual([0x30, 0x10]); // its external pins
    expect(next).toBeInstanceOf(Promise);
    fw.send(pins);
    await next;
    expect(onSync).toHaveBeenCalledTimes(2);
  });

  it('stop() tells a waiting firmware to end and lets a pending act() return', async () => {
    const { run, fw } = setup();
    const pending = run.act();
    expect(pending).toBeInstanceOf(Promise);
    run.stop();
    await pending;
    expect(fw.state()).toBe(STATE.STOP);
    expect(run.act()).toBeUndefined();
  });
});
