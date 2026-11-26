// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import { PopOut } from '../../../src/ui/popout';

function fakeWindow() {
  const doc = document.implementation.createHTMLDocument('');
  const listeners = new Map<string, Array<() => void>>();
  const win = {
    document: doc,
    closed: false,
    focus: vi.fn(),
    close: vi.fn(() => {
      if (win.closed) return;
      win.closed = true;
      for (const l of listeners.get('pagehide') ?? []) l();
    }),
    addEventListener: (type: string, l: () => void) => listeners.set(type, [...(listeners.get(type) ?? []), l]),
    fire: (type: string) => { for (const l of listeners.get(type) ?? []) l(); },
  };
  return win;
}

let popup: ReturnType<typeof fakeWindow>;
let host: ReturnType<typeof fakeWindow> & { open: Mock };
let el: HTMLElement;
let onMoved: Mock<(win: Window) => void>;
const dockIds = () => [...document.getElementById('dock')!.children].map((c) => c.id || c.className);

beforeEach(() => {
  document.head.innerHTML = '<style>.x { color: red }</style>';
  document.body.innerHTML = '<div id="dock"><span id="before"></span><section id="code">code</section><span id="after"></span></div>';
  el = document.getElementById('code')!;
  popup = fakeWindow();
  host = Object.assign(fakeWindow(), { document, open: vi.fn(() => popup) });
  onMoved = vi.fn<(win: Window) => void>();
});
afterEach(() => vi.useRealTimers());

const make = () => new PopOut(host as unknown as Window, el, {
  name: 'simlab-code', title: 'Code', width: 800, height: 600, awayText: 'The Code area is in its own window.', onMoved,
});

it('moves the element into its own window and leaves a bar with Bring back', () => {
  const pop = make();
  expect(pop.open()).toBe(true);
  expect(host.open).toHaveBeenCalledWith('', 'simlab-code', 'popup,width=800,height=600');
  expect(popup.document.body.firstElementChild).toBe(el);
  expect(popup.document.body.className).toBe('popout-window');
  expect(el.classList.contains('popped')).toBe(true);
  expect(popup.document.head.querySelector('style')?.textContent).toBe('.x { color: red }');
  expect(popup.document.title).toBe('Code');
  expect(dockIds()).toEqual(['before', 'popout-away', 'after']);
  expect(document.querySelector('.popout-away')?.textContent).toContain('The Code area is in its own window.');
  expect(onMoved).toHaveBeenLastCalledWith(popup);
  expect(pop.isOut).toBe(true);
  expect(pop.window).toBe(popup);
});

it('dock() puts the element back where it was and closes the window', () => {
  const pop = make();
  pop.open();
  pop.dock();
  expect(dockIds()).toEqual(['before', 'code', 'after']);
  expect(el.classList.contains('popped')).toBe(false);
  expect(popup.close).toHaveBeenCalled();
  expect(onMoved).toHaveBeenLastCalledWith(host);
  expect(pop.isOut).toBe(false);
});

it("comes back when the pop-out is closed with the window's own button", () => {
  const pop = make();
  pop.open();
  popup.close();
  expect(dockIds()).toEqual(['before', 'code', 'after']);
  expect(pop.isOut).toBe(false);
});

it('notices a closed window even without pagehide', () => {
  vi.useFakeTimers();
  const pop = make();
  pop.open();
  popup.closed = true;
  vi.advanceTimersByTime(600);
  expect(pop.isOut).toBe(false);
  expect(dockIds()).toEqual(['before', 'code', 'after']);
});

it('Bring back docks it', () => {
  const pop = make();
  pop.open();
  document.querySelector<HTMLButtonElement>('.popout-away button')!.click();
  expect(pop.isOut).toBe(false);
});

it('reports a blocked pop-up and moves nothing', () => {
  host.open = vi.fn(() => null);
  const pop = make();
  expect(pop.open()).toBe(false);
  expect(dockIds()).toEqual(['before', 'code', 'after']);
  expect(onMoved).not.toHaveBeenCalled();
});

it('closes its pop-out when the main window goes away, and focuses it on a second open', () => {
  const pop = make();
  pop.open();
  expect(pop.open()).toBe(true);
  expect(popup.focus).toHaveBeenCalled();
  host.fire('pagehide');
  expect(popup.close).toHaveBeenCalled();
});
