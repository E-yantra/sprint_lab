// @vitest-environment jsdom
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { TerminalPanel } from '../../../src/ui/terminal-panel';

let onPopOutToggle: Mock<() => void>;
let panel: TerminalPanel;
const q = <T extends HTMLElement>(sel: string) => panel.element.querySelector<T>(sel)!;

beforeEach(() => {
  onPopOutToggle = vi.fn();
  panel = new TerminalPanel(document, { run: async () => 0, complete: (line) => ({ line, options: [] }) }, { onPopOutToggle });
  document.body.replaceChildren(panel.element);
});

it('has a TERMINAL bar above the terminal', () => {
  expect(q('.panel-title').textContent).toBe('TERMINAL');
  expect(panel.element.contains(panel.terminal.element)).toBe(true);
  expect(panel.element.getAttribute('aria-label')).toBe('Terminal');
});

it('the Logs checkbox hides and shows log lines; Clear empties the output', () => {
  const box = q<HTMLInputElement>('[data-action="logs"]');
  expect(box.checked).toBe(true);
  box.checked = false;
  box.dispatchEvent(new Event('change'));
  expect(panel.terminal.logsVisible).toBe(false);
  panel.terminal.log('info', '[INFO] [1.000000000] [n]: hi');
  q<HTMLButtonElement>('[data-action="clear"]').click();
  expect(panel.terminal.text()).toBe('');
});

it('pops out, relabels the button, and reveals the newest output after a move', () => {
  q<HTMLButtonElement>('[data-action="popout"]').click();
  expect(onPopOutToggle).toHaveBeenCalled();
  panel.setPoppedOut(true);
  expect(q('[data-action="popout"]').textContent).toBe('Dock');
  panel.setPoppedOut(false);
  expect(q('[data-action="popout"]').textContent).toBe('Undock');
  expect(q('[data-action="clear"]').textContent).toBe('Clear');
  const reveal = vi.spyOn(panel.terminal, 'reveal');
  panel.onMoved();
  expect(reveal).toHaveBeenCalled();
});
