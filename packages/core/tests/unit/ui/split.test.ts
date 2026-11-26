// @vitest-environment jsdom
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { clampSize, Split, type SplitOptions } from '../../../src/ui/split';
import { memoryStorage } from '../../helpers';

let container: HTMLElement;
let handle: HTMLElement;
let onResize: Mock<() => void>;
const rect = (width: number, height: number) => () =>
  ({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
const v = (name: string) => container.style.getPropertyValue(name);
const down = (x: number, y: number) => handle.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: x, clientY: y }));
const move = (x: number, y: number) => handle.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
const up = () => handle.dispatchEvent(new MouseEvent('pointerup'));
const key = (k: string) => handle.dispatchEvent(new KeyboardEvent('keydown', { key: k }));

beforeEach(() => {
  document.body.innerHTML = '<div id="c"><div id="h"></div></div>';
  container = document.getElementById('c')!;
  handle = document.getElementById('h')!;
  container.getBoundingClientRect = rect(1000, 800);
  onResize = vi.fn<() => void>();
});

const explorer = (storage = memoryStorage(), over: Partial<SplitOptions> = {}) => new Split({
  container, handle, axis: 'x', side: 'start', name: 'explorer', cssVar: '--explorer-w', key: 'k.explorer',
  defaultSize: 220, min: 160, minOther: 480, collapsedSize: 28, collapsible: true, label: 'Resize the Explorer',
  onResize, storage: () => storage, ...over,
});

it('clamps a size so the other pane keeps its minimum', () => {
  expect(clampSize(50, 1000, 160, 480)).toBe(160);
  expect(clampSize(900, 1000, 160, 480)).toBe(520);
  expect(clampSize(300.4, 1000, 160, 480)).toBe(300);
});

it('sizes the start pane by dragging, and remembers size and collapse', () => {
  const s = memoryStorage();
  const split = explorer(s);
  expect(v('--explorer-w')).toBe('220px');
  expect(handle.getAttribute('role')).toBe('separator');
  expect(handle.getAttribute('aria-orientation')).toBe('vertical');
  down(220, 10);
  move(300, 10);
  up();
  expect(v('--explorer-w')).toBe('300px');
  handle.dispatchEvent(new MouseEvent('dblclick'));
  expect(split.collapsed).toBe(true);
  expect(v('--explorer-w')).toBe('28px');
  expect(container.classList.contains('explorer-collapsed')).toBe(true);
  const again = explorer(s);
  expect(again.collapsed).toBe(true);
  expect(again.openSize).toBe(300);
  again.setCollapsed(false);
  expect(v('--explorer-w')).toBe('300px');
  expect(onResize).toHaveBeenCalled();
});

it('sizes an end pane from the right and from the bottom, and arrow keys grow it', () => {
  const right = explorer(memoryStorage(), { side: 'end', name: 'right', cssVar: '--right-w', key: 'k.right', defaultSize: 520, min: 280, minOther: 320, collapsible: false });
  down(480, 10);
  move(600, 10);
  up();
  expect(v('--right-w')).toBe('400px');
  key('ArrowLeft');
  expect(v('--right-w')).toBe('424px');
  expect(right.openSize).toBe(424);
  handle.dispatchEvent(new MouseEvent('dblclick'));
  expect(right.collapsed).toBe(false); // not collapsible
  const term = explorer(memoryStorage(), { axis: 'y', side: 'end', name: 'terminal', cssVar: '--terminal-h', key: 'k.t', defaultSize: 240, min: 90, minOther: 120 });
  expect(handle.getAttribute('aria-orientation')).toBe('horizontal');
  down(10, 560);
  move(10, 500);
  up();
  expect(v('--terminal-h')).toBe('300px');
  key('ArrowUp');
  expect(term.openSize).toBe(324);
});

it('never lets a remembered size squeeze the other pane', () => {
  const s = memoryStorage({ 'k.explorer': JSON.stringify({ size: 900, collapsed: false }) });
  const split = explorer(s);
  expect(v('--explorer-w')).toBe('520px');
  expect(split.openSize).toBe(900); // the preference is kept for a bigger screen
});

it('shows only the bar while the pane is away, and works without storage', () => {
  const split = explorer(memoryStorage(), { storage: () => { throw new Error('SecurityError'); } });
  split.setAway(true);
  expect(v('--explorer-w')).toBe('28px');
  expect(container.classList.contains('explorer-away')).toBe(true);
  split.setAway(false);
  expect(v('--explorer-w')).toBe('220px');
  key('ArrowRight');
  expect(v('--explorer-w')).toBe('244px');
});

it('two dividers in one container leave the middle pane its minimum', () => {
  container.getBoundingClientRect = rect(1280, 800);
  const s = memoryStorage({
    'k.explorer': JSON.stringify({ size: 500, collapsed: false }),
    'k.right': JSON.stringify({ size: 900, collapsed: false }),
  });
  const otherHandle = document.createElement('div');
  container.append(otherHandle);
  let right: Split | null = null;
  const left = explorer(s, { minOther: 368, reserve: () => right?.shownSize ?? 0, onResize: () => right?.refresh() });
  right = explorer(s, {
    handle: otherHandle, side: 'end', name: 'right', cssVar: '--right-w', key: 'k.right', defaultSize: 520, min: 280,
    minOther: 368, collapsible: false, reserve: () => left.shownSize, onResize: () => left.refresh(),
  });
  expect(left.shownSize).toBe(500);
  expect(right.shownSize).toBe(412);
  expect(1280 - left.shownSize - right.shownSize - 8).toBeGreaterThanOrEqual(360);
  // Dragging the right pane wider still cannot squeeze the middle.
  otherHandle.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 800, clientY: 10 }));
  otherHandle.dispatchEvent(new MouseEvent('pointermove', { clientX: 100, clientY: 10 }));
  otherHandle.dispatchEvent(new MouseEvent('pointerup'));
  expect(right.shownSize).toBe(412);
});
