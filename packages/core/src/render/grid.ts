/** The floor grid's line segments: one line on every cell boundary between two corners. */
import type { GridSettings } from '../exercise/manifest';

/** Just above a MuJoCo floor plane at z = 0, so the lines are not hidden in it. */
const LIFT = 0.0005;

/** Boundaries from `from` to `to` every `cell`; the last one is clamped onto `to` when it lands within a rounding error. */
function boundaries(from: number, to: number, cell: number): number[] {
  const out: number[] = [];
  const n = Math.floor((to - from) / cell + 1e-6);
  for (let k = 0; k <= n; k += 1) out.push(from + k * cell);
  if (Math.abs(out[out.length - 1] - to) < 1e-6 * Math.max(1, Math.abs(to))) out[out.length - 1] = to;
  return out;
}

/** xyz pairs for THREE.LineSegments: lines of constant x first, then constant y. */
export function gridLines({ cell, from, to }: GridSettings, z = 0): Float32Array {
  const xs = boundaries(from[0], to[0], cell);
  const ys = boundaries(from[1], to[1], cell);
  const h = z + LIFT;
  const out: number[] = [];
  for (const x of xs) out.push(x, from[1], h, x, to[1], h);
  for (const y of ys) out.push(from[0], y, h, to[0], y, h);
  return new Float32Array(out);
}
