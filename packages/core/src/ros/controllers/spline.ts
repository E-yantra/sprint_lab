/**
 * Trajectory interpolation as ros2_controllers' joint_trajectory_controller
 * does it ("splines"): linear between points with positions only, cubic when
 * both points have velocities, quintic when both also have accelerations.
 */

export interface Waypoint { time: number; positions: number[]; velocities?: number[]; accelerations?: number[] }
export interface Sample { positions: number[]; velocities: number[]; accelerations: number[] }

const complete = (w: Waypoint, key: 'velocities' | 'accelerations') =>
  w.positions.length > 0 && (w[key]?.length ?? 0) === w.positions.length;
const zeros = (n: number) => new Array<number>(n).fill(0);

export function sampleSegment(a: Waypoint, b: Waypoint, t: number): Sample {
  const n = b.positions.length;
  const T = b.time - a.time;
  if (T <= 0) {
    return { positions: [...b.positions], velocities: complete(b, 'velocities') ? [...b.velocities!] : zeros(n), accelerations: zeros(n) };
  }
  const s = Math.min(Math.max(t - a.time, 0), T);
  const cubic = complete(a, 'velocities') && complete(b, 'velocities');
  const quintic = cubic && complete(a, 'accelerations') && complete(b, 'accelerations');
  const out: Sample = { positions: [], velocities: [], accelerations: [] };
  for (let j = 0; j < n; j += 1) {
    const p0 = a.positions[j];
    const p1 = b.positions[j];
    const h = p1 - p0;
    let c: number[];
    if (quintic) {
      const v0 = a.velocities![j];
      const v1 = b.velocities![j];
      const a0 = a.accelerations![j];
      const a1 = b.accelerations![j];
      c = [
        p0, v0, a0 / 2,
        (20 * h - (8 * v1 + 12 * v0) * T - (3 * a0 - a1) * T ** 2) / (2 * T ** 3),
        (-30 * h + (14 * v1 + 16 * v0) * T + (3 * a0 - 2 * a1) * T ** 2) / (2 * T ** 4),
        (12 * h - 6 * (v1 + v0) * T + (a1 - a0) * T ** 2) / (2 * T ** 5),
      ];
    } else if (cubic) {
      const v0 = a.velocities![j];
      const v1 = b.velocities![j];
      c = [p0, v0, (3 * h - (2 * v0 + v1) * T) / T ** 2, (-2 * h + (v0 + v1) * T) / T ** 3, 0, 0];
    } else {
      c = [p0, h / T, 0, 0, 0, 0];
    }
    out.positions.push(c[0] + c[1] * s + c[2] * s ** 2 + c[3] * s ** 3 + c[4] * s ** 4 + c[5] * s ** 5);
    out.velocities.push(c[1] + 2 * c[2] * s + 3 * c[3] * s ** 2 + 4 * c[4] * s ** 3 + 5 * c[5] * s ** 4);
    out.accelerations.push(2 * c[2] + 6 * c[3] * s + 12 * c[4] * s ** 2 + 20 * c[5] * s ** 3);
  }
  return out;
}

export function sampleTrajectory(start: Waypoint, points: Waypoint[], t: number): Sample & { index: number; finished: boolean } {
  const last = points.at(-1);
  if (!last) {
    const n = start.positions.length;
    return { positions: [...start.positions], velocities: zeros(n), accelerations: zeros(n), index: -1, finished: true };
  }
  if (t >= last.time) {
    const n = last.positions.length;
    return {
      positions: [...last.positions],
      velocities: complete(last, 'velocities') ? [...last.velocities!] : zeros(n),
      accelerations: zeros(n),
      index: points.length - 1,
      finished: true,
    };
  }
  let previous = start;
  for (let i = 0; i < points.length; i += 1) {
    if (t < points[i].time) return { ...sampleSegment(previous, points[i], t), index: i - 1, finished: false };
    previous = points[i];
  }
  throw new Error('unreachable: t is before the last point');
}
