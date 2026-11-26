import { expect, it } from 'vitest';
import { gridLines } from '../../../src/render/grid';

/** Segments as [[x1, y1], [x2, y2]] pairs, rounded to the millimetre. */
const segments = (a: Float32Array) => {
  const out: number[][][] = [];
  for (let i = 0; i < a.length; i += 6) out.push([[a[i], a[i + 1]], [a[i + 3], a[i + 4]]].map((p) => p.map((v) => Math.round(v * 1000) / 1000)));
  return out;
};

it('draws a line on every cell boundary between the corners', () => {
  const lines = segments(gridLines({ cell: 0.5, from: [-0.25, 0], to: [0.75, 1] }));
  expect(lines).toEqual([
    [[-0.25, 0], [-0.25, 1]], [[0.25, 0], [0.25, 1]], [[0.75, 0], [0.75, 1]], // x = const
    [[-0.25, 0], [0.75, 0]], [[-0.25, 0.5], [0.75, 0.5]], [[-0.25, 1], [0.75, 1]], // y = const
  ]);
});

it('lines up with the PacBot 2A maze walls (0.22 m cells, walls at -0.11 + 0.22k)', () => {
  const lines = segments(gridLines({ cell: 0.22, from: [-0.11, -0.11], to: [3.19, 3.19] }));
  expect(lines).toHaveLength(32); // 16 boundaries each way for 15 cells
  expect(lines[15]).toEqual([[3.19, -0.11], [3.19, 3.19]]); // the last x line lands on the far wall, not short of it
  expect(lines[7]).toEqual([[1.43, -0.11], [1.43, 3.19]]);
});

it('stops at the far corner even when it is not a whole number of cells away', () => {
  const lines = segments(gridLines({ cell: 0.4, from: [0, 0], to: [1, 0.4] }));
  expect(lines.filter(([[x1], [x2]]) => x1 === x2).map(([[x]]) => x)).toEqual([0, 0.4, 0.8]);
});

it('sits just above a floor at z = 0', () => {
  const a = gridLines({ cell: 1, from: [0, 0], to: [1, 1] });
  for (let i = 2; i < a.length; i += 3) expect(a[i]).toBeCloseTo(0.0005);
});

it('sits just above a floor below z = 0 (e.g. the SO-101 tabletop room)', () => {
  const a = gridLines({ cell: 1, from: [0, 0], to: [1, 1] }, -0.75);
  for (let i = 2; i < a.length; i += 3) expect(a[i]).toBeCloseTo(-0.7495);
});
