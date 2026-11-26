import { expect, it } from 'vitest';
import { FrameLoop } from '../../../src/ui/frame-loop';

function fakeFrames() {
  const queue = new Map<number, () => void>();
  let id = 0;
  return {
    requestAnimationFrame: (cb: () => void) => { id += 1; queue.set(id, cb); return id; },
    cancelAnimationFrame: (handle: number) => { queue.delete(handle); },
    step() {
      const cbs = [...queue.values()];
      queue.clear();
      for (const cb of cbs) cb();
    },
    get pending() { return queue.size; },
  };
}

it('ticks with seconds since the last frame, from its own clock', () => {
  let now = 1000;
  const a = fakeFrames();
  const ticks: number[] = [];
  new FrameLoop(a as unknown as Window, (dt) => ticks.push(dt), () => now);
  now = 1016;
  a.step();
  now = 1050;
  a.step();
  expect(ticks.map((t) => +t.toFixed(3))).toEqual([0.016, 0.034]);
});

it('moves to another window without ever running twice per frame', () => {
  const a = fakeFrames();
  const b = fakeFrames();
  const ticks: number[] = [];
  const loop = new FrameLoop(a as unknown as Window, (dt) => ticks.push(dt), () => 0);
  loop.setWindow(b as unknown as Window);
  expect(a.pending).toBe(0);
  expect(b.pending).toBe(1);
  b.step();
  expect(ticks).toHaveLength(1);
  expect(b.pending).toBe(1);
});

it('keeps running after a tick throws', () => {
  const a = fakeFrames();
  new FrameLoop(a as unknown as Window, () => { throw new Error('boom'); }, () => 0);
  expect(() => a.step()).toThrow('boom');
  expect(a.pending).toBe(1);
});
