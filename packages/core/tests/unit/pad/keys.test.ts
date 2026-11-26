// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { duckKeyInput, HeldKeys, JOINT_KEYS, padInput } from '../../../src/pad/keys';

const key = (type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
  const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

describe('HeldKeys', () => {
  let keys: HeldKeys;
  let digit: ReturnType<typeof vi.fn<(n: number) => void>>;
  beforeEach(() => {
    document.body.innerHTML = '<input id="text" /><div class="cm-editor"><div id="code" tabindex="0"></div></div><input id="range" type="range" />';
    digit = vi.fn<(n: number) => void>();
    keys = new HeldKeys(['KeyW', 'ArrowUp', 'Space'], digit);
    keys.attach(window);
  });

  it('tracks the pad\'s keys while they are held', () => {
    key('keydown', 'KeyW');
    expect(keys.has('KeyW')).toBe(true);
    key('keyup', 'KeyW');
    expect(keys.has('KeyW')).toBe(false);
  });

  it('stops the page scrolling for arrows and Space it uses', () => {
    expect(key('keydown', 'ArrowUp').defaultPrevented).toBe(true);
    expect(key('keydown', 'ArrowDown').defaultPrevented).toBe(false); // not one of this pad's keys
  });

  it('ignores keys typed into the editor, the terminal or any field, and shortcuts', () => {
    key('keydown', 'KeyW', {}, document.getElementById('text')!);
    key('keydown', 'KeyW', {}, document.getElementById('code')!);
    key('keydown', 'KeyW', {}, document.getElementById('range')!);
    key('keydown', 'KeyW', { ctrlKey: true });
    expect(keys.has('KeyW')).toBe(false);
  });

  it('lets go of everything when the window loses focus', () => {
    key('keydown', 'KeyW');
    window.dispatchEvent(new Event('blur'));
    expect(keys.has('KeyW')).toBe(false);
  });

  it('reports number keys (pick a robot)', () => {
    key('keydown', 'Digit2');
    expect(digit).toHaveBeenCalledWith(2);
  });

  it('counts on-screen buttons as held keys', () => {
    keys.press('KeyW');
    expect(keys.has('KeyW')).toBe(true);
    keys.release('KeyW');
    expect(keys.has('KeyW')).toBe(false);
  });

  it('ignores everything while off, and forgets what was held', () => {
    key('keydown', 'KeyW');
    keys.setEnabled(false);
    expect(keys.has('KeyW')).toBe(false);
    key('keydown', 'KeyW');
    expect(keys.has('KeyW')).toBe(false);
  });

  it('stops listening once detached', () => {
    keys.dispose();
    key('keydown', 'KeyW');
    expect(keys.has('KeyW')).toBe(false);
  });
});

describe('padInput', () => {
  const held = (...codes: string[]) => (code: string) => codes.includes(code);
  const still = { x: 0, y: 0 };

  it('drive: W/S or ↑/↓ drive, A/D or ←/→ turn, the stick does both', () => {
    expect(padInput('drive', held('KeyW', 'KeyA'), still)).toMatchObject({ forward: 1, turn: 1, strafe: 0 });
    expect(padInput('drive', held('ArrowDown', 'ArrowRight'), still)).toMatchObject({ forward: -1, turn: -1 });
    expect(padInput('drive', held(), { x: 0.5, y: 1 })).toMatchObject({ forward: 1, turn: -0.5 });
  });

  it('omni: A/D slide sideways and Q/E (or ←/→) turn', () => {
    expect(padInput('omni', held('KeyA', 'KeyE'), still)).toMatchObject({ strafe: 1, turn: -1 });
    expect(padInput('omni', held('ArrowLeft'), still)).toMatchObject({ turn: 1, strafe: 0 });
    expect(padInput('omni', held(), { x: -1, y: 0 })).toMatchObject({ strafe: 1 });
  });

  it('quad: W/S/A/D tilt, ↑/↓ climb, ←/→ yaw', () => {
    expect(padInput('quad', held('KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft'), still)).toMatchObject({ forward: -1, strafe: -1, climb: 1, turn: 1 });
  });

  it('Shift goes faster, Space stops everything, and nothing exceeds full', () => {
    expect(padInput('drive', held('KeyW', 'ShiftLeft'), still).fast).toBe(true);
    expect(padInput('drive', held('KeyW', 'Space'), { x: 1, y: 1 })).toMatchObject({ forward: 0, turn: 0 });
    expect(padInput('drive', held('KeyW', 'ArrowUp'), { x: 0, y: 1 }).forward).toBe(1);
  });

  it('pairs keys with the arm\'s joints, up then down', () => {
    expect(JOINT_KEYS.slice(0, 2)).toEqual([['KeyQ', 'KeyA'], ['KeyW', 'KeyS']]);
  });
});

it('maps the duck keys: WASD left stick, arrows right stick, IJKL D-pad, R = A, G = B, Enter = Start, Backspace = Select', () => {
  const held = new Set(['KeyW', 'KeyD', 'ArrowLeft', 'KeyI', 'KeyR', 'Enter']);
  const input = duckKeyInput((c) => held.has(c), { x: 0, y: 0 }, { x: 0, y: 0.5 });
  expect(input.left).toEqual({ x: 1, y: 1 });
  expect(input.right).toEqual({ x: -1, y: 0.5 });
  expect([...input.held].sort()).toEqual(['A', 'start', 'up']);
});
