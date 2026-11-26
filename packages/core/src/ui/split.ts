/**
 * A draggable divider between two panes, VS Code style. It sizes one pane
 * (`side`: the left/top `start` pane or the right/bottom `end` pane) through
 * a CSS variable on the container; the other pane takes the rest. Drag it,
 * use the arrow keys, or double-click / Enter to collapse a collapsible pane.
 * Size and collapsed state are remembered per browser, and the shown size is
 * always limited so the other pane keeps `minOther` pixels.
 */
import { browserStorage, type StorageGetter } from './code-store';

export interface SplitOptions {
  container: HTMLElement;
  handle: HTMLElement;
  axis: 'x' | 'y';
  side: 'start' | 'end';
  /** Prefix of the container classes <name>-collapsed and <name>-away. */
  name: string;
  cssVar: string;
  key: string;
  defaultSize: number;
  min: number;
  minOther: number;
  /** Space other panes in the same container already take (e.g. the other divider's pane), added to minOther. */
  reserve?: () => number;
  /** Pixels before this pane's own start (a `start` pane that is not first in its container, e.g. after the Explorer). */
  offset?: () => number;
  /** The element whose box limits the pane, when it is not the container (e.g. a container with display: contents). */
  measure?: () => HTMLElement;
  collapsedSize?: number;
  collapsible?: boolean;
  label: string;
  onResize(): void;
  storage?: StorageGetter;
}

export const SPLIT_STEP = 24;

export function clampSize(size: number, available: number, min: number, minOther: number): number {
  return Math.round(Math.max(min, Math.min(size, available - minOther)));
}

const OPPOSITE: Record<string, string> = { ArrowUp: 'ArrowDown', ArrowDown: 'ArrowUp', ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' };

export class Split {
  private size: number;
  private isCollapsed = false;
  private isAway = false;
  private shown = Number.NaN;
  private readonly storage: StorageGetter;

  constructor(private readonly o: SplitOptions) {
    this.storage = o.storage ?? browserStorage;
    this.size = o.defaultSize;
    const saved = this.read();
    if (saved && Number.isFinite(saved.size) && saved.size >= o.min) this.size = saved.size;
    if (saved && o.collapsible) this.isCollapsed = Boolean(saved.collapsed);
    const h = o.handle;
    h.setAttribute('role', 'separator');
    h.setAttribute('aria-orientation', o.axis === 'x' ? 'vertical' : 'horizontal');
    h.setAttribute('aria-label', o.label);
    h.tabIndex = 0;
    h.addEventListener('pointerdown', (e) => this.startDrag(e));
    if (o.collapsible) h.addEventListener('dblclick', () => this.toggle());
    const grow = o.axis === 'y' ? (o.side === 'end' ? 'ArrowUp' : 'ArrowDown') : (o.side === 'start' ? 'ArrowRight' : 'ArrowLeft');
    h.addEventListener('keydown', (e) => {
      if (e.key === grow) this.resizeTo(this.size + SPLIT_STEP);
      else if (e.key === OPPOSITE[grow]) this.resizeTo(this.size - SPLIT_STEP);
      else if (e.key === 'Enter' && o.collapsible) this.toggle();
      else return;
      e.preventDefault();
    });
    // Re-limit the shown size when the window (and so the container) changes size.
    const Observer = o.container.ownerDocument.defaultView?.ResizeObserver;
    if (Observer) new Observer(() => this.apply()).observe(o.container);
    this.apply();
  }

  get collapsed(): boolean {
    return this.isCollapsed;
  }

  get openSize(): number {
    return this.size;
  }

  /** The size the pane has on screen now (after limits, collapse and away). */
  get shownSize(): number {
    return this.shown;
  }

  /** Re-apply the limits, e.g. after a neighbouring divider changed. */
  refresh(): void {
    this.apply();
  }

  setCollapsed(collapsed: boolean): void {
    if (collapsed && !this.o.collapsible) return;
    this.isCollapsed = collapsed;
    this.apply();
    this.write();
  }

  toggle(): void {
    this.setCollapsed(!this.isCollapsed);
  }

  setAway(away: boolean): void {
    this.isAway = away;
    this.apply();
  }

  private available(): number {
    const r = (this.o.measure?.() ?? this.o.container).getBoundingClientRect();
    return this.o.axis === 'x' ? r.width : r.height;
  }

  private resizeTo(size: number): void {
    const available = this.available();
    this.size = available > 0 ? clampSize(size, available, this.o.min, this.minOther()) : Math.max(this.o.min, Math.round(size));
    this.isCollapsed = false;
    this.apply();
    this.write();
  }

  private startDrag(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    const h = this.o.handle;
    h.setPointerCapture?.(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = (this.o.measure?.() ?? this.o.container).getBoundingClientRect();
      const { axis, side } = this.o;
      const raw = axis === 'x'
        ? (side === 'start' ? ev.clientX - r.left - (this.o.offset?.() ?? 0) : r.right - ev.clientX)
        : (side === 'start' ? ev.clientY - r.top : r.bottom - ev.clientY);
      this.size = clampSize(raw, axis === 'x' ? r.width : r.height, this.o.min, this.minOther());
      this.isCollapsed = false;
      this.apply();
    };
    const up = () => {
      h.removeEventListener('pointermove', move);
      h.removeEventListener('pointerup', up);
      this.write();
    };
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', up);
  }

  private apply(): void {
    const available = this.available();
    const open = available > 0 ? clampSize(this.size, available, this.o.min, this.minOther()) : this.size;
    const shown = this.isAway || this.isCollapsed ? (this.o.collapsedSize ?? 0) : open;
    const c = this.o.container;
    c.style.setProperty(this.o.cssVar, `${shown}px`);
    c.classList.toggle(`${this.o.name}-collapsed`, this.isCollapsed && !this.isAway);
    c.classList.toggle(`${this.o.name}-away`, this.isAway);
    this.o.handle.setAttribute('aria-valuenow', String(shown));
    // Only report real changes: neighbouring dividers refresh each other from onResize.
    if (shown === this.shown) return;
    this.shown = shown;
    this.o.onResize();
  }

  private minOther(): number {
    return this.o.minOther + (this.o.reserve?.() ?? 0);
  }

  private read(): { size: number; collapsed: boolean } | null {
    try {
      const raw = this.storage()?.getItem(this.o.key);
      return raw ? (JSON.parse(raw) as { size: number; collapsed: boolean }) : null;
    } catch {
      return null;
    }
  }

  private write(): void {
    try {
      this.storage()?.setItem(this.o.key, JSON.stringify({ size: this.size, collapsed: this.isCollapsed }));
    } catch {
      // Remembering the layout is a convenience.
    }
  }
}
