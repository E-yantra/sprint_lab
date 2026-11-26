import { expect, it } from 'vitest';
import { createInbox, INBOX_BYTES, InboxReader, InboxWriter, parseFromPython, stringifyForPython } from '../../../src/python/inbox';

const pair = (bytes?: number) => {
  const sab = createInbox(bytes);
  return { w: new InboxWriter(sab), r: new InboxReader(sab) };
};
const timed = (fn: () => void) => {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
};

it('is 4 MiB by default', () => {
  expect(createInbox().byteLength).toBeGreaterThanOrEqual(INBOX_BYTES);
  expect(INBOX_BYTES).toBe(4 * 1024 * 1024);
});

it('delivers events in order, as JSON texts, once', () => {
  const { w, r } = pair(1024);
  expect(r.drain()).toEqual([]);
  expect(w.write({ t: 'msg', n: 1 })).toBe(true);
  expect(w.write({ t: 'msg', n: 2 })).toBe(true);
  expect(r.drain().map((s) => JSON.parse(s) as unknown)).toEqual([{ t: 'msg', n: 1 }, { t: 'msg', n: 2 }]);
  expect(r.drain()).toEqual([]);
});

it('wraps around the end of the ring', () => {
  const { w, r } = pair(64);
  for (let i = 0; i < 50; i += 1) {
    expect(w.write({ i, pad: 'xxxxxxxxxx' })).toBe(true);
    expect((JSON.parse(r.drain()[0]) as { i: number }).i).toBe(i);
  }
});

it('refuses an event that does not fit, and takes it once the reader catches up', () => {
  const { w, r } = pair(64);
  const big = { pad: 'x'.repeat(40) };
  expect(w.write(big)).toBe(true);
  expect(w.write(big)).toBe(false);
  expect(r.drain()).toHaveLength(1);
  expect(w.write(big)).toBe(true);
});

it('carries non-ASCII text', () => {
  const { w, r } = pair(256);
  w.write({ s: 'café 90° →' });
  expect((JSON.parse(r.drain()[0]) as { s: string }).s).toBe('café 90° →');
});

it('shares the sim time, and wakes the reader on writes and on clock changes only', () => {
  const { w, r } = pair(256);
  w.setTime(1.25);
  expect(r.time()).toBe(1.25);
  expect(timed(() => r.wait(500))).toBeLessThan(100); // the tick happened since the last wait
  expect(timed(() => r.wait(60))).toBeGreaterThanOrEqual(50); // nothing new: waits it out
  w.setTime(1.25); // same time (paused sim): no wake-up
  expect(timed(() => r.wait(60))).toBeGreaterThanOrEqual(50);
  w.write({});
  expect(timed(() => r.wait(500))).toBeLessThan(100);
  w.wake();
  expect(timed(() => r.wait(500))).toBeLessThan(100);
});

it('marks NaN and infinities for Python, and leaves real nulls and the word null alone', () => {
  expect(stringifyForPython({ data: [NaN, Infinity, -Infinity, 1] }))
    .toBe('{"data":[{"$nonfinite":"NaN"},{"$nonfinite":"Infinity"},{"$nonfinite":"-Infinity"},1]}');
  expect(stringifyForPython({ value: null, text: 'null' })).toBe('{"value":null,"text":"null"}');
  const back = parseFromPython('{"data":[{"$nonfinite":"NaN"},{"$nonfinite":"-Infinity"},2],"other":{"$nonfinite":"x","y":1}}') as {
    data: number[]; other: unknown;
  };
  expect(Number.isNaN(back.data[0])).toBe(true);
  expect(back.data.slice(1)).toEqual([-Infinity, 2]);
  expect(back.other).toEqual({ $nonfinite: 'x', y: 1 });
});
