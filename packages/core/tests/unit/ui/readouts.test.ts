// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { SensorInfo } from '../../../src/engine/sim';
import { quatToRpy, Readouts, type ReadoutSource } from '../../../src/ui/readouts';

const SENSORS: SensorInfo[] = [
  { name: 'tof_fl', type: 7, dim: 1 },
  { name: 'gyro', type: 3, dim: 3 },
  { name: 'custom', type: 48, dim: 2 },
];

/** 90° yaw: half-angle 45° about z. */
const YAW_90: [number, number, number, number] = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];

let root: HTMLElement;
let clock: number;
let readouts: Readouts;
let tof: number;
const source: ReadoutSource = {
  getBodyPose: () => ({ position: [0.5, -1.25, 2], quaternion: YAW_90 }),
  getSensors: () => ({ tof_fl: [tof], gyro: [0, 0.5, -0.25], custom: [1, 2] }),
};

beforeEach(() => {
  document.body.innerHTML = '<div id="readouts"></div>';
  root = document.getElementById('readouts')!;
  clock = 1000;
  tof = 0.123;
  readouts = new Readouts(root, () => clock);
});

const cells = (selector: string) => Array.from(root.querySelectorAll(`${selector} td`)).map((td) => td.textContent);

describe('quatToRpy', () => {
  it('is zero for no rotation', () => {
    expect(quatToRpy([1, 0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('reads yaw, pitch and roll (ZYX, as tf2 does)', () => {
    expect(quatToRpy(YAW_90)[2]).toBeCloseTo(Math.PI / 2, 9);
    const half = Math.PI / 12; // 30° about y
    const [roll, pitch, yaw] = quatToRpy([Math.cos(half), 0, Math.sin(half), 0]);
    expect(pitch).toBeCloseTo(Math.PI / 6, 9);
    expect(roll).toBeCloseTo(0, 9);
    expect(yaw).toBeCloseTo(0, 9);
  });
});

describe('Readouts', () => {
  it('hides itself when the scene has no free bodies and no sensors', () => {
    readouts.show({ bodies: [], sensors: [], units: 'deg' });
    expect(root.hidden).toBe(true);
  });

  it('shows the pose of each free body, angles in the exercise units', () => {
    readouts.show({ bodies: ['drone'], sensors: [], units: 'deg' });
    readouts.update(source);
    expect(root.hidden).toBe(false);
    const row = root.querySelector('[data-body="drone"]')!;
    expect(row.getAttribute('title')).toBe('Same numbers as /sim/drone/pose');
    expect(cells('[data-body="drone"]')).toEqual(['0.500', '-1.250', '2.000', '0.0', '0.0', '90.0']);
    expect(root.textContent).toContain('POSE');
    expect(root.querySelector('[data-readouts="sensors"]')).toBeNull();
  });

  it('shows angles in radians when the exercise uses radians', () => {
    readouts.show({ bodies: ['drone'], sensors: [], units: 'rad' });
    readouts.update(source);
    expect(cells('[data-body="drone"]').slice(3)).toEqual(['0.000', '0.000', '1.571']);
    expect(root.querySelector('thead')!.textContent).toContain('rad');
  });

  it('shows each sensor with its unit; a rangefinder with no hit reads "no hit"', () => {
    readouts.show({ bodies: [], sensors: SENSORS, units: 'deg' });
    readouts.update(source);
    expect(cells('[data-sensor="tof_fl"]')).toEqual(['0.123', 'm']);
    expect(cells('[data-sensor="gyro"]')).toEqual(['0.000, 0.500, -0.250', 'rad/s']);
    expect(cells('[data-sensor="custom"]')).toEqual(['1.000, 2.000', '']);
    tof = -1;
    clock += 1000;
    readouts.update(source);
    expect(cells('[data-sensor="tof_fl"]')[0]).toBe('no hit');
  });

  it('refreshes at most ten times a second unless forced', () => {
    readouts.show({ bodies: [], sensors: SENSORS, units: 'deg' });
    readouts.update(source);
    tof = 0.5;
    clock += 50;
    readouts.update(source);
    expect(cells('[data-sensor="tof_fl"]')[0]).toBe('0.123');
    readouts.update(source, true);
    expect(cells('[data-sensor="tof_fl"]')[0]).toBe('0.500');
  });

  it('replaces the previous scene on show', () => {
    readouts.show({ bodies: ['drone'], sensors: SENSORS, units: 'deg' });
    readouts.show({ bodies: ['cube'], sensors: [], units: 'deg' });
    expect(root.querySelectorAll('[data-body]')).toHaveLength(1);
    expect(root.querySelector('[data-sensor]')).toBeNull();
  });
});
