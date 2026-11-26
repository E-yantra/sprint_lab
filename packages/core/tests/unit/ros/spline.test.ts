import { describe, expect, it } from 'vitest';
import { sampleSegment, sampleTrajectory, type Waypoint } from '../../../src/ros/controllers/spline';

describe('sampleSegment', () => {
  it('is linear with positions only', () => {
    const s = sampleSegment({ time: 0, positions: [0] }, { time: 2, positions: [1] }, 0.5);
    expect(s.positions[0]).toBeCloseTo(0.25, 12);
    expect(s.velocities[0]).toBeCloseTo(0.5, 12);
    expect(s.accelerations[0]).toBe(0);
  });

  it('is cubic with velocities and matches both ends', () => {
    const a: Waypoint = { time: 1, positions: [0], velocities: [1] };
    const b: Waypoint = { time: 3, positions: [2], velocities: [-1] };
    for (const [t, w] of [[1, a], [3, b]] as const) {
      const s = sampleSegment(a, b, t);
      expect(s.positions[0]).toBeCloseTo(w.positions[0], 9);
      expect(s.velocities[0]).toBeCloseTo(w.velocities![0], 9);
    }
  });

  it('is quintic with accelerations and matches both ends', () => {
    const a: Waypoint = { time: 0, positions: [0], velocities: [0], accelerations: [1] };
    const b: Waypoint = { time: 1, positions: [1], velocities: [0.5], accelerations: [-2] };
    for (const [t, w] of [[0, a], [1, b]] as const) {
      const s = sampleSegment(a, b, t);
      expect(s.positions[0]).toBeCloseTo(w.positions[0], 9);
      expect(s.velocities[0]).toBeCloseTo(w.velocities![0], 9);
      expect(s.accelerations[0]).toBeCloseTo(w.accelerations![0], 9);
    }
  });

  it('clamps t to the segment and handles zero-length segments', () => {
    const a: Waypoint = { time: 0, positions: [0] };
    const b: Waypoint = { time: 1, positions: [1] };
    expect(sampleSegment(a, b, -5).positions).toEqual([0]);
    expect(sampleSegment(a, b, 9).positions).toEqual([1]);
    expect(sampleSegment(b, { time: 1, positions: [3] }, 1).positions).toEqual([3]);
  });
});

describe('sampleTrajectory', () => {
  const start: Waypoint = { time: 0, positions: [0, 0], velocities: [0, 0], accelerations: [0, 0] };
  const points: Waypoint[] = [{ time: 1, positions: [1, -1] }, { time: 2, positions: [2, 0] }];

  it('interpolates from the start state, then between points', () => {
    expect(sampleTrajectory(start, points, 0.5)).toMatchObject({ positions: [0.5, -0.5], index: -1, finished: false });
    expect(sampleTrajectory(start, points, 1.5)).toMatchObject({ positions: [1.5, -0.5], index: 0, finished: false });
  });

  it('holds the last point once finished', () => {
    expect(sampleTrajectory(start, points, 5)).toMatchObject({ positions: [2, 0], velocities: [0, 0], index: 1, finished: true });
  });
});
