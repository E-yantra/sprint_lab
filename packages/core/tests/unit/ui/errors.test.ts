// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBanner } from '../../../src/ui/errors';

let el: HTMLElement;
let banner: ErrorBanner;
beforeEach(() => {
  document.body.innerHTML = '<div id="error"></div>';
  el = document.getElementById('error')!;
  banner = new ErrorBanner(el);
});

describe('ErrorBanner', () => {
  it('starts hidden', () => {
    expect(banner.visible).toBe(false);
    expect(el.hidden).toBe(true);
  });

  it('shows the message as text, keeping line breaks', () => {
    banner.show('line 3: bad\n<img src=x onerror=alert(1)>');
    expect(banner.visible).toBe(true);
    expect(el.querySelector('pre')!.textContent).toBe('line 3: bad\n<img src=x onerror=alert(1)>');
    expect(el.querySelector('img')).toBeNull();
  });

  it('runs an action button and hides itself', () => {
    const run = vi.fn();
    banner.show('unstable', { label: 'Reset', run });
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Reset')!.click();
    expect(run).toHaveBeenCalledOnce();
    expect(banner.visible).toBe(false);
  });

  it('can be dismissed', () => {
    banner.show('x');
    el.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!.click();
    expect(banner.visible).toBe(false);
  });
});
