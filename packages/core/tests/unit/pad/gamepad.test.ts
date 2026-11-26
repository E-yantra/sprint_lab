import { expect, it } from 'vitest';
import { readGamepad } from '../../../src/pad/gamepad';

const pad = (mapping: string, axes: number[], pressed: number[] = []) => ({
  connected: true, mapping, axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
});

it('reads a standard-mapping pad: stick y up positive, face buttons, D-pad, Start/Select, Home', () => {
  const read = readGamepad([null, pad('standard', [0.5, -1, 0, 0.5], [0, 1, 9, 8, 12, 16])])!;
  expect(read.left).toEqual({ x: 0.5, y: 1 });
  expect(read.right).toEqual({ x: 0, y: -0.5 });
  expect([...read.held].sort()).toEqual(['A', 'B', 'home', 'select', 'start', 'up']);
});

it('prefers a standard-mapping pad, else uses the first connected one', () => {
  expect(readGamepad([pad('', [1, 0, 0, 0]), pad('standard', [0, 0, 0, 0])])!.left.x).toBe(0);
  expect(readGamepad([pad('', [1, 0, 0, 0])])!.left.x).toBe(1);
});

it('from a pad without the standard mapping takes only the left stick: its other axes and buttons are numbered differently', () => {
  // e.g. Firefox on Linux: axis 2 is a trigger resting at -1, which the standard layout reads as the right stick.
  const read = readGamepad([pad('', [0.5, -1, -1, 0.3], [0, 9])])!;
  expect(read.left).toEqual({ x: 0.5, y: 1 });
  expect(read.right).toEqual({ x: 0, y: 0 });
  expect([...read.held]).toEqual([]);
  expect(read.standard).toBe(false);
  expect(readGamepad([pad('standard', [0, 0, 0, 0])])!.standard).toBe(true);
});

it('is null with no pad, or when the browser has no Gamepad API', () => {
  expect(readGamepad([null])).toBeNull();
  expect(readGamepad(undefined)).toBeNull();
});
