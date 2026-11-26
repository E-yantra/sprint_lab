import { describe, expect, it } from 'vitest';
import { Controller, ROBOT } from '../../../../src/brains/microduck/controller';
import { JOINTS } from '../../../../src/brains/microduck/constants';
import { ZERO_COMMAND, type Command } from '../../../../src/brains/microduck/observation';

const HOME = JOINTS.map((_, i) => i / 100);
const SENSORS = { gyro: [0, 0, 0], gravity: [0, 0, -1], positions: [...HOME], velocities: JOINTS.map(() => 0) };
const DT = 0.02;

/** A network that records what it observed and answers a fixed action. */
function net(action = 0.1) {
  const seen: Float32Array[] = [];
  return { seen, run: async (obs: Float32Array) => { seen.push(Float32Array.from(obs)); return new Float32Array(14).fill(action); } };
}
const walking = (cmd: Partial<Command> = {}): Command => ({ ...ZERO_COMMAND, ...cmd });

describe('network choice', () => {
  it('walks with only a walk network, whatever the twist', async () => {
    const c = new Controller({ walk: net() }, HOME);
    expect((await c.step(SENSORS, walking(), false, DT)).label).toBe('walk');
  });

  it('stands below the 0.05 twist threshold when a stand network exists, walks above it', async () => {
    const c = new Controller({ walk: net(), stand: net() }, HOME);
    expect((await c.step(SENSORS, walking({ twist: [0.04, 0, 0] }), false, DT)).label).toBe('stand');
    expect((await c.step(SENSORS, walking({ twist: [0.3, 0, 0] }), false, DT)).label).toBe('walk');
  });

  it('body mode zeroes the twist the network observes and picks the stand network when there is one', async () => {
    const walk = net();
    const c = new Controller({ walk, stand: net() }, HOME);
    expect((await c.step(SENSORS, walking({ twist: [0.3, 0, 0] }), true, DT)).label).toBe('stand');
    const c2 = new Controller({ walk }, HOME);
    await c2.step(SENSORS, walking({ twist: [0.3, 0, 0] }), true, DT);
    expect(Array.from(walk.seen.at(-1)!.slice(48, 51))).toEqual([0, 0, 0]);
  });
});

describe('targets', () => {
  it('are home + action with training tuning, and the raw action is fed back next step', async () => {
    const walk = net(0.1);
    const c = new Controller({ walk }, HOME);
    const step = await c.step(SENSORS, walking(), false, DT);
    step.targets.forEach((t, i) => expect(t).toBeCloseTo(HOME[i] + 0.1, 6));
    await c.step(SENSORS, walking(), false, DT);
    expect(walk.seen[1][34]).toBeCloseTo(0.1, 6);
  });

  it('with the robot\'s tuning scale walking by 0.9 and low-pass from the second step (head 0.5, legs 0.7)', async () => {
    const c = new Controller({ walk: net(0.1) }, HOME, ROBOT);
    const first = await c.step(SENSORS, walking({ twist: [0.3, 0, 0] }), false, DT);
    expect(first.targets[0]).toBeCloseTo(HOME[0] + 0.09, 6);
    const second = await c.step(SENSORS, walking({ twist: [0.3, 0, 0] }), false, DT);
    expect(second.targets[0]).toBeCloseTo(first.targets[0], 6);
  });

  it('refuses a non-finite action and keeps its state', async () => {
    const bad = { run: async () => new Float32Array(14).fill(Number.NaN) };
    const c = new Controller({ walk: bad }, HOME);
    await expect(c.step(SENSORS, walking(), false, DT)).rejects.toThrow('The walk policy gave a non-finite action');
    expect(Array.from(c.lastAction)).toEqual(new Array(14).fill(0));
  });
});

describe('sit and stand', () => {
  it('sits with the posture flag 1, refuses to stand while settling for 2 s, rises for 1 s with flag 0, then walks', async () => {
    const sitstand = net();
    const c = new Controller({ walk: net(), sitstand }, HOME);
    expect(c.sitToggle()).toEqual({ ok: true, did: 'sit' });
    expect((await c.step(SENSORS, walking({ twist: [0.3, 0.1, 0] }), false, DT)).label).toBe('sit');
    expect(Array.from(sitstand.seen[0].slice(48, 51))).toEqual([1, 0, 0]);
    expect(c.sitToggle()).toEqual({ ok: false, reason: 'still sitting down' });
    for (let i = 0; i < 100; i += 1) await c.step(SENSORS, walking(), false, DT);
    expect(c.sitToggle()).toEqual({ ok: true, did: 'stand' });
    const labels: string[] = [];
    for (let i = 0; i < 52; i += 1) labels.push((await c.step(SENSORS, walking(), false, DT)).label);
    expect(labels.slice(0, 50).every((l) => l === 'rise')).toBe(true);
    expect(labels.at(-1)).toBe('walk');
    expect(Array.from(sitstand.seen.at(-1)!.slice(48, 51))).toEqual([0, 0, 0]);
  });

  it('refuses without a sitstand network, mid-rise, and refuses moves from the seat', async () => {
    expect(new Controller({ walk: net() }, HOME).sitToggle()).toEqual({ ok: false, reason: 'no sitstand policy loaded' });
    const c = new Controller({ walk: net(), sitstand: net(), ground_pick: net() }, HOME);
    c.sitToggle();
    expect(c.startGroundPick()).toBe('the robot is sitting — stand it up first');
  });
});

describe('ground pick', () => {
  it('feeds (cos 2πφ, sin 2πφ, 0) with head and body zeroed, φ advancing dt/4, and hands back at φ = 0.7', async () => {
    const pick = net();
    const c = new Controller({ walk: net(), ground_pick: pick }, HOME);
    expect(c.startGroundPick()).toBeNull();
    const labels: string[] = [];
    for (let i = 0; i < 141; i += 1) labels.push((await c.step(SENSORS, walking({ head: [0.5, 0.5, 0.5, 0.5] }), false, DT)).label);
    expect(Array.from(pick.seen[0].slice(48, 55))).toEqual([1, 0, 0, 0, 0, 0, 0]);
    const a = 2 * Math.PI * 0.005;
    expect(pick.seen[1][48]).toBeCloseTo(Math.cos(a), 6);
    expect(pick.seen[1][49]).toBeCloseTo(Math.sin(a), 6);
    expect(labels.slice(0, 140).every((l) => l === 'ground_pick')).toBe(true);
    expect(labels[140]).toBe('walk');
  });

  it('is refused without its network and while another pick runs; stopMoves ends it', async () => {
    expect(new Controller({ walk: net() }, HOME).startGroundPick()).toBe('no ground-pick policy loaded');
    const c = new Controller({ walk: net(), ground_pick: net(), sitstand: net() }, HOME);
    c.startGroundPick();
    expect(c.startGroundPick()).toBe('a ground pick is running');
    expect(c.sitToggle()).toEqual({ ok: false, reason: 'a ground pick is running' });
    c.stopMoves();
    expect(c.busy).toBe(false);
  });
});
