import { describe, expect, it } from 'vitest';
import { DuckPad, NO_INPUT, mergeInputs, type DuckButton, type DuckInput } from '../../../src/pad/duck';

const input = (left = { x: 0, y: 0 }, right = { x: 0, y: 0 }, held: DuckButton[] = []): DuckInput => ({ left, right, held: new Set(held) });
const frame = (pad: DuckPad, i: DuckInput, dt = 1 / 60) => pad.update(i, dt, false);

describe('modes and sticks (pad_axes defaults)', () => {
  it('drive (default): left y -> vx, left x -> -vy, right x -> -yaw, asymmetric limits, deadzone 0.1', () => {
    const pad = new DuckPad();
    expect(pad.mode).toBe('drive');
    expect(frame(pad, input({ x: 0.5, y: 1 }, { x: -1, y: 0 })).target.twist).toEqual([0.4, -0.15, 1.0]);
    expect(frame(pad, input({ x: 0.05, y: -0.5 })).target.twist).toEqual([-0.2, 0, 0]);
    expect(frame(pad, input()).target).toMatchObject({ head: [0, 0, 0, 0], bodyActive: false });
  });

  it('D-pad up: head mode — no walking; right y -> neck, -left y -> head pitch, -left x -> yaw, right x -> roll, × 2.5', () => {
    const pad = new DuckPad();
    frame(pad, input(undefined, undefined, ['up']));
    const { target } = frame(pad, input({ x: 0.4, y: 0.2 }, { x: 0.6, y: -0.2 }));
    expect(pad.mode).toBe('head');
    expect(target.twist).toEqual([0, 0, 0]);
    [-0.5, -0.5, -1, 1.5].forEach((v, i) => expect(target.head[i]).toBeCloseTo(v, 9));
  });

  it('D-pad right: head + move — left y -> vx, -left x -> yaw, no strafe; -right y -> head pitch, -right x -> head yaw', () => {
    const pad = new DuckPad();
    frame(pad, input(undefined, undefined, ['right']));
    const { target } = frame(pad, input({ x: 1, y: 0.5 }, { x: 0.4, y: 0.4 }));
    expect(target.twist).toEqual([0.2, 0, -1.0]);
    expect(target.head).toEqual([0, -1, -1, 0]);
  });

  it('D-pad down: body + head — no walking; left y -> body z (-0.025..0.010), left x -> roll × 0.2618', () => {
    const pad = new DuckPad();
    frame(pad, input(undefined, undefined, ['down']));
    const up = frame(pad, input({ x: 1, y: 1 })).target;
    expect(up).toMatchObject({ twist: [0, 0, 0], bodyActive: true });
    expect(up.body.z).toBeCloseTo(0.010, 9);
    expect(up.body.roll).toBeCloseTo(0.2618, 9);
    expect(frame(pad, input({ x: 0, y: -1 })).target.body.z).toBeCloseTo(-0.025, 9);
    frame(pad, input(undefined, undefined, ['left']));
    expect(frame(pad, input()).target.bodyActive).toBe(false);
  });
});

describe('buttons', () => {
  it('A sits or stands and B picks, once per press', () => {
    const pad = new DuckPad();
    expect(frame(pad, input(undefined, undefined, ['A'])).requests).toEqual(['sit']);
    expect(frame(pad, input(undefined, undefined, ['A'])).requests).toEqual([]);
    expect(frame(pad, input(undefined, undefined, ['B'])).requests).toEqual(['ground_pick']);
  });

  it('Start: a tap is start; held 1.5 s is home (once, back to drive mode), and its release is not a tap', () => {
    const pad = new DuckPad();
    frame(pad, input(undefined, undefined, ['start']));
    expect(frame(pad, input()).requests).toEqual(['start']);
    frame(pad, input(undefined, undefined, ['up']));
    const held: string[] = [];
    for (let i = 0; i < 100; i += 1) held.push(...frame(pad, input(undefined, undefined, ['start'])).requests);
    expect(held).toEqual(['home']);
    expect(pad.mode).toBe('drive');
    expect(frame(pad, input()).requests).toEqual([]);
  });

  it('Select: a tap does nothing; released after 2–4 s rests; held 4 s shuts down', () => {
    const pad = new DuckPad();
    frame(pad, input(undefined, undefined, ['select']));
    expect(frame(pad, input()).requests).toEqual([]);
    for (let i = 0; i < 150; i += 1) frame(pad, input(undefined, undefined, ['select']));
    expect(frame(pad, input()).requests).toEqual(['rest']);
    const held: string[] = [];
    for (let i = 0; i < 250; i += 1) held.push(...frame(pad, input(undefined, undefined, ['select'])).requests);
    expect(held).toEqual(['shutdown']);
    expect(frame(pad, input()).requests).toEqual([]);
  });

  it('a gamepad that disappears for 1 s asks to sit once', () => {
    const pad = new DuckPad();
    pad.update(NO_INPUT, 0.1, true);
    const out: string[] = [];
    for (let i = 0; i < 70; i += 1) out.push(...pad.update(NO_INPUT, 1 / 60, false).requests);
    expect(out).toEqual(['pad_lost']);
  });
});

it('merges inputs: sticks add and clamp, buttons join', () => {
  const m = mergeInputs(input({ x: 0.8, y: 0 }, undefined, ['A']), input({ x: 0.8, y: 0.2 }, undefined, ['B']), null);
  expect(m.left).toEqual({ x: 1, y: 0.2 });
  expect([...m.held].sort()).toEqual(['A', 'B']);
});
