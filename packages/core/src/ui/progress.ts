/**
 * Loading card over the 3D view, while the physics engine and then the exercise's files arrive:
 * the e-Yantra "e" mark, with red sweeping across it from left to right again and again (it
 * shows that something is happening, not how much is left), a short line saying what is being
 * prepared, and the details small underneath. A <progress> element stays for screen readers.
 */
import type { LoadProgress } from '../exercise/loader';

/** "12 KB" below 1 MB (so tiny files don't read "0.0 MB"), else "4.2 MB". */
export function formatSize(bytes: number): string {
  return bytes < 1e6 ? `${Math.floor(bytes / 1e3)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

/** The e-Yantra mark (packages/core/public/brand/eyantra-e.png, from e-yantra.org). */
const LOGO = 'brand/eyantra-e.png';
/** The card stays at least this long once shown, even when loading is quicker (the logo is seen). */
export const MIN_VISIBLE_MS = 2000;

export class LoadingOverlay {
  private readonly label = document.createElement('div');
  private readonly detail = document.createElement('div');
  private readonly bar = document.createElement('progress');

  /** When the card appeared (performance.now()), or null while hidden. */
  private shownAt: number | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly el: HTMLElement, private readonly minVisibleMs = MIN_VISIBLE_MS, private readonly now: () => number = () => performance.now()) {
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    const logo = document.createElement('div');
    logo.className = 'loading-logo';
    logo.setAttribute('aria-hidden', 'true');
    const base = document.createElement('img');
    base.className = 'loading-logo-base';
    base.src = LOGO;
    base.alt = '';
    const fill = document.createElement('img');
    fill.className = 'loading-logo-fill';
    fill.src = LOGO;
    fill.alt = '';
    logo.append(base, fill);
    this.label.className = 'loading-label';
    this.detail.className = 'loading-detail';
    this.bar.className = 'loading-bar';
    el.replaceChildren(logo, this.label, this.detail, this.bar);
    el.hidden = true;
  }

  /** Engine download: total size is not reliable (compressed transfer), so the bar only shows activity. */
  showEngine(bytes: number): void {
    this.label.textContent = 'Starting the simulator…';
    this.detail.textContent = bytes > 0 ? `physics engine · ${formatSize(bytes)}` : 'physics engine';
    this.bar.removeAttribute('value');
    this.reveal();
  }

  showFiles({ done, total, bytes }: LoadProgress): void {
    this.label.textContent = 'Setting up the arena…';
    this.detail.textContent = `${done} of ${total} files · ${formatSize(bytes)}`;
    this.bar.max = Math.max(total, 1);
    this.bar.value = total === 0 ? 1 : done;
    this.reveal();
  }

  /** Hide: at once if it has been up for MIN_VISIBLE_MS, else when that time is reached. */
  hide(): void {
    if (this.el.hidden) return;
    const left = this.shownAt === null ? 0 : this.minVisibleMs - (this.now() - this.shownAt);
    if (left <= 0) {
      this.hideNow();
      return;
    }
    if (this.hideTimer === null) this.hideTimer = setTimeout(() => this.hideNow(), left);
  }

  private reveal(): void {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.el.hidden || this.shownAt === null) this.shownAt = this.now();
    this.el.hidden = false;
  }

  private hideNow(): void {
    if (this.hideTimer !== null) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    this.shownAt = null;
    this.el.hidden = true;
  }

  get visible(): boolean {
    return !this.el.hidden;
  }
}
