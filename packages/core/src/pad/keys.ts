/**
 * Keyboard input for the pads: which keys (by KeyboardEvent.code, so any
 * keyboard layout works) are held now, plus on-screen buttons that count as
 * held keys. Keys typed into the editor, the terminal or any field are left
 * alone, and so are shortcuts with Ctrl, Alt or Cmd.
 */
import type { DuckButton, DuckInput, Stick } from './duck';
import type { PadKind, PadInput } from './pad';

/** The arm's joint keys, up then down, assigned to its joints in order. */
export const JOINT_KEYS: Array<[string, string]> = [
  ['KeyQ', 'KeyA'], ['KeyW', 'KeyS'], ['KeyE', 'KeyD'], ['KeyR', 'KeyF'], ['KeyT', 'KeyG'], ['KeyY', 'KeyH'], ['KeyU', 'KeyJ'], ['KeyI', 'KeyK'],
];

/** The duck pad's keys: the face buttons, Start/Select and the D-pad (sticks are WASD and the arrows). */
export const DUCK_KEYS: Array<[string, DuckButton]> = [
  ['KeyR', 'A'], ['KeyG', 'B'], ['Enter', 'start'], ['Backspace', 'select'],
  ['KeyI', 'up'], ['KeyJ', 'left'], ['KeyK', 'down'], ['KeyL', 'right'],
];

/** Keys each pad uses (Shift and Space for every pad, number keys to pick a robot are handled apart). */
export const PAD_KEYS: Record<PadKind | 'joints' | 'duck', string[]> = {
  drive: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
  omni: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
  quad: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
  car: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
  joints: JOINT_KEYS.flat(),
  duck: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ...DUCK_KEYS.map(([code]) => code)],
};
const ALWAYS = ['ShiftLeft', 'ShiftRight', 'Space'];

/** True when a key press belongs to whatever has focus: a field, the code editor or the terminal. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return Boolean(el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .cm-editor, .terminal'));
}

export class HeldKeys {
  private readonly held = new Set<string>();
  private readonly codes: Set<string>;
  private readonly detach: Array<() => void> = [];
  private enabled = true;

  constructor(codes: string[], private readonly onDigit: (n: number) => void = () => undefined) {
    this.codes = new Set([...codes, ...ALWAYS]);
  }

  /** Listen in a window (the page, or a pop-out the 3D view moved to). */
  attach(win: Window): void {
    const down = (e: KeyboardEvent) => {
      if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (digit) {
        this.onDigit(Number(digit[1]));
        return;
      }
      if (!this.codes.has(e.code)) return;
      e.preventDefault(); // arrows and Space would scroll the page
      this.held.add(e.code);
    };
    const up = (e: KeyboardEvent) => { this.held.delete(e.code); };
    const blur = () => this.held.clear();
    win.addEventListener('keydown', down);
    win.addEventListener('keyup', up);
    win.addEventListener('blur', blur);
    this.detach.push(() => {
      win.removeEventListener('keydown', down);
      win.removeEventListener('keyup', up);
      win.removeEventListener('blur', blur);
    });
  }

  has(code: string): boolean {
    return this.held.has(code);
  }

  /** An on-screen button pressed or released. */
  press(code: string): void {
    if (this.enabled) this.held.add(code);
  }

  release(code: string): void {
    this.held.delete(code);
  }

  /** Off while a program drives the robot. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.held.clear();
  }

  dispose(): void {
    for (const off of this.detach.splice(0)) off();
    this.held.clear();
  }
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** What the held keys and the stick (x right, y up, each -1..1) ask the pad for. */
export function padInput(kind: PadKind, held: (code: string) => boolean, stick: { x: number; y: number }): PadInput {
  const axis = (plus: string[], minus: string[]) => (plus.some(held) ? 1 : 0) - (minus.some(held) ? 1 : 0);
  const fast = held('ShiftLeft') || held('ShiftRight');
  if (held('Space')) return { forward: 0, strafe: 0, turn: 0, climb: 0, fast };
  if (kind === 'quad') {
    return {
      forward: clamp(axis(['KeyW'], ['KeyS']) + stick.y),
      strafe: clamp(axis(['KeyA'], ['KeyD']) - stick.x),
      turn: axis(['ArrowLeft'], ['ArrowRight']),
      climb: axis(['ArrowUp'], ['ArrowDown']),
      fast,
    };
  }
  const forward = clamp(axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) + stick.y);
  if (kind === 'omni') {
    return {
      forward,
      strafe: clamp(axis(['KeyA'], ['KeyD']) - stick.x),
      turn: clamp(axis(['KeyQ', 'ArrowLeft'], ['KeyE', 'ArrowRight'])),
      climb: 0,
      fast,
    };
  }
  return { forward, strafe: 0, turn: clamp(axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']) - stick.x), climb: 0, fast };
}

/** What the held keys and the on-screen sticks ask the duck pad for. */
export function duckKeyInput(held: (code: string) => boolean, left: Stick, right: Stick): DuckInput {
  const axis = (plus: string, minus: string) => (held(plus) ? 1 : 0) - (held(minus) ? 1 : 0);
  const buttons = new Set<DuckButton>();
  for (const [code, b] of DUCK_KEYS) if (held(code)) buttons.add(b);
  return {
    left: { x: clamp(axis('KeyD', 'KeyA') + left.x), y: clamp(axis('KeyW', 'KeyS') + left.y) },
    right: { x: clamp(axis('ArrowRight', 'ArrowLeft') + right.x), y: clamp(axis('ArrowUp', 'ArrowDown') + right.y) },
    held: buttons,
  };
}
