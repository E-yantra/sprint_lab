// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatSize, LoadingOverlay } from '../../../src/ui/progress';

let el: HTMLElement;
let overlay: LoadingOverlay;
beforeEach(() => {
  document.body.innerHTML = '<div id="loading"></div>';
  el = document.getElementById('loading')!;
  overlay = new LoadingOverlay(el, 0); // no minimum time in most tests
});
afterEach(() => vi.useRealTimers());
const bar = () => el.querySelector('progress')!;
const label = () => `${el.querySelector('.loading-label')!.textContent} · ${el.querySelector('.loading-detail')!.textContent}`;

describe('LoadingOverlay', () => {
  it('shows the e-Yantra mark, its colour sweeping in (not tied to the progress)', () => {
    const imgs = el.querySelectorAll<HTMLImageElement>('.loading-logo img');
    expect(imgs).toHaveLength(2);
    for (const img of imgs) expect(img.getAttribute('src')).toBe('brand/eyantra-e.png');
    expect(el.querySelector('.loading-logo')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('starts hidden', () => {
    expect(overlay.visible).toBe(false);
    expect(el.hidden).toBe(true);
  });

  it('shows the engine download with megabytes and an activity-only bar', () => {
    overlay.showEngine(4_200_000);
    expect(overlay.visible).toBe(true);
    expect(label()).toBe('Starting the simulator… · physics engine · 4.2 MB');
    expect(bar().hasAttribute('value')).toBe(false); // indeterminate
  });

  it('shows exercise files as a count with a real progress bar', () => {
    overlay.showFiles({ done: 12, total: 21, bytes: 6_400_000 });
    expect(label()).toBe('Setting up the arena… · 12 of 21 files · 6.4 MB');
    expect(bar().value).toBe(12);
    expect(bar().max).toBe(21);
  });

  it('does not divide by zero when an exercise needs no downloads', () => {
    overlay.showFiles({ done: 0, total: 0, bytes: 0 });
    expect(bar().max).toBe(1);
    expect(bar().value).toBe(1);
  });

  it('switches back to an activity-only bar when the engine stage follows a file stage', () => {
    overlay.showFiles({ done: 1, total: 2, bytes: 10 });
    overlay.showEngine(0);
    expect(bar().hasAttribute('value')).toBe(false);
  });

  it('hides', () => {
    overlay.showEngine(1);
    overlay.hide();
    expect(overlay.visible).toBe(false);
  });

  it('announces progress to screen readers politely', () => {
    expect(el.getAttribute('role')).toBe('status');
    expect(el.getAttribute('aria-live')).toBe('polite');
  });
});

describe('formatSize', () => {
  it('shows kilobytes below 1 MB, so the first small files do not read "0.0 MB"', () => {
    expect(formatSize(0)).toBe('0 KB');
    expect(formatSize(12_345)).toBe('12 KB');
    expect(formatSize(999_999)).toBe('999 KB');
  });

  it('shows megabytes with one decimal from 1 MB up', () => {
    expect(formatSize(1_000_000)).toBe('1.0 MB');
    expect(formatSize(9_690_000)).toBe('9.7 MB');
  });

  it('uses kilobytes in the card for small totals', () => {
    overlay.showFiles({ done: 2, total: 21, bytes: 4_800 });
    expect(label()).toBe('Setting up the arena… · 2 of 21 files · 4 KB');
  });

  it('stays at least 2 s once shown, so the logo is seen even when loading is quick', () => {
    vi.useFakeTimers();
    let clock = 0;
    const slow = new LoadingOverlay(el, 2000, () => clock);
    slow.showEngine(1);
    clock = 300;
    slow.hide();
    expect(slow.visible).toBe(true);
    clock = 2000;
    vi.advanceTimersByTime(1700);
    expect(slow.visible).toBe(false);
    slow.showFiles({ done: 0, total: 1, bytes: 0 });
    clock = 6000;
    slow.hide();
    expect(slow.visible).toBe(false); // up for 4 s already: hides at once
  });
});
