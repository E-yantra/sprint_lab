// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { setLabel } from '../../../src/ui/icons';

it('labels a button with an icon, one word and a tooltip', () => {
  const b = document.createElement('button');
  setLabel(b, 'play', 'Run', 'Run the starter code');
  expect(b.textContent).toBe('Run');
  expect(b.title).toBe('Run the starter code');
  const svg = b.querySelector('svg')!;
  expect(svg.getAttribute('aria-hidden')).toBe('true');
  expect(svg.classList.contains('icon')).toBe(true);
});

it('relabelling replaces the old icon and word', () => {
  const b = document.createElement('button');
  setLabel(b, 'undock', 'Undock', 'Open in its own window');
  setLabel(b, 'dock', 'Dock', 'Put it back in the page');
  expect(b.querySelectorAll('svg')).toHaveLength(1);
  expect(b.textContent).toBe('Dock');
  expect(b.title).toBe('Put it back in the page');
});

it('an icon-only button keeps its accessible name in aria-label', () => {
  const b = document.createElement('button');
  setLabel(b, 'hide', '', 'Hide the Explorer');
  expect(b.textContent).toBe('');
  expect(b.getAttribute('aria-label')).toBe('Hide the Explorer');
});
