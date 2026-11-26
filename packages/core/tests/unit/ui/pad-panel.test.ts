// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { HeldKeys, PAD_KEYS } from '../../../src/pad/keys';
import { PadPanel } from '../../../src/ui/pad-panel';

let keys: HeldKeys;
let onSelect: ReturnType<typeof vi.fn<(i: number) => void>>;
const make = (kind: 'drive' | 'omni' | 'quad', robots = ['bot']) => {
  const panel = new PadPanel(document, kind, keys, robots, { onSelect });
  document.body.replaceChildren(panel.element);
  return panel;
};
const pointer = (type: string, el: Element, x = 0, y = 0) =>
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }));
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button[data-code]')];
const codes = () => buttons().map((b) => b.dataset.code);
const chips = () => buttons().map((b) => b.querySelector('.chip')?.textContent);

beforeEach(() => {
  keys = new HeldKeys(PAD_KEYS.omni);
  onSelect = vi.fn<(i: number) => void>();
});

it('shows the buttons each pad uses, with the keys that work them', () => {
  make('drive');
  expect(codes()).toEqual(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space']);
  expect(chips()).toEqual(['W', 'A', 'S', 'D', 'SPACE']);
  make('omni');
  expect(codes()).toEqual(['KeyQ', 'KeyW', 'KeyE', 'KeyA', 'KeyS', 'KeyD', 'Space']);
  make('quad');
  expect(codes()).toEqual(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space']);
  expect(document.querySelector('.pad-hint')!.textContent).toContain('↑/↓ climb');
});

it('names what a button does and marks the Space key per kind', () => {
  make('drive');
  expect(document.querySelector<HTMLButtonElement>('button[data-code="KeyW"]')!.title).toBe('Forward (W)');
  expect(document.querySelector<HTMLButtonElement>('button[data-code="Space"]')!.textContent).toContain('STOP');
  make('quad');
  expect(document.querySelector<HTMLButtonElement>('button[data-code="KeyA"]')!.title).toBe('Tilt left (A)');
  expect(document.querySelector<HTMLButtonElement>('button[data-code="Space"]')!.textContent).toContain('LEVEL');
});

it('an on-screen button counts as a held key until the pointer lets go', () => {
  make('drive');
  const w = document.querySelector<HTMLButtonElement>('button[data-code="KeyW"]')!;
  expect(w.tabIndex).toBe(-1); // never takes focus, so Space cannot click it
  pointer('pointerdown', w);
  expect(keys.has('KeyW')).toBe(true);
  pointer('pointerup', w);
  expect(keys.has('KeyW')).toBe(false);
  pointer('pointerdown', w);
  pointer('pointerleave', w);
  expect(keys.has('KeyW')).toBe(false);
});

it('the joystick follows a drag, within its circle, and springs back on release', () => {
  const panel = make('drive');
  const stick = document.querySelector<HTMLElement>('.stick')!;
  stick.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
  pointer('pointerdown', stick, 50, 50);
  pointer('pointermove', stick, 75, 50);
  expect(panel.stick).toEqual({ x: 0.5, y: 0 });
  pointer('pointermove', stick, 50, -100); // far above: clamped to the rim, up is +y
  expect(panel.stick.x).toBeCloseTo(0);
  expect(panel.stick.y).toBeCloseTo(1);
  pointer('pointerup', stick, 50, -100);
  expect(panel.stick).toEqual({ x: 0, y: 0 });
});

it('offers a robot picker only when there are several robots', () => {
  make('omni');
  expect(document.querySelector('.pad-robots')).toBeNull();
  const panel = make('omni', ['r1', 'r2', 'r3']);
  const picks = [...document.querySelectorAll<HTMLButtonElement>('.pad-robots button')];
  expect(picks.map((b) => b.textContent)).toEqual(['1', '2', '3']);
  expect(picks[0].title).toBe('Drive r1 (key 1)');
  picks[2].click();
  expect(onSelect).toHaveBeenCalledWith(2);
  panel.setSelected(2);
  expect(picks.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
});

it('shows held keys and the readout each frame', () => {
  const panel = make('drive');
  keys.press('KeyA');
  panel.refresh('left_wheel -3.0 · right_wheel 3.0');
  expect(document.querySelector('button[data-code="KeyA"]')!.classList.contains('held')).toBe(true);
  expect(document.querySelector('.pad-readout')!.textContent).toBe('left_wheel -3.0 · right_wheel 3.0');
});

it('locks while a program drives the robot', () => {
  const panel = make('drive');
  panel.setDriven(true);
  expect(document.querySelector('.pad')!.classList.contains('driven')).toBe(true);
  expect(document.querySelector('.pad-note')!.textContent).toBe('Your program is driving: manual control is off until it stops.');
  const w = document.querySelector<HTMLButtonElement>('button[data-code="KeyW"]')!;
  expect(w.disabled).toBe(true);
});

it('gives the car pad the drive keys with steering hints', () => {
  const panel = new PadPanel(document, 'car', keys, ['car'], { onSelect });
  document.body.replaceChildren(panel.element);
  expect(codes()).toEqual(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space']);
  expect(panel.element.textContent).toContain('A/D steer');
});
