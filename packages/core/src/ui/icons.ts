/**
 * Button icons (Lucide, ISC licence, bundled so the page works offline) and the
 * one-word-plus-tooltip button label used across the workbench.
 */
import {
  ChevronDown, ChevronRight, Copy, Download, Eraser, FolderOpen, Gamepad2, Menu, Minimize2, Minus,
  PanelLeftClose, PanelLeftOpen, Pause, Play, Plus, RefreshCw, RotateCcw, Square, SquareArrowOutUpRight, SquareTerminal,
} from 'lucide';

const ICONS = {
  play: Play,
  stop: Square,
  reset: RotateCcw,
  save: Download,
  undock: SquareArrowOutUpRight,
  dock: Minimize2,
  clear: Eraser,
  restart: RefreshCw,
  pause: Pause,
  open: FolderOpen,
  copy: Copy,
  hide: PanelLeftClose,
  show: PanelLeftOpen,
  menu: Menu,
  pad: Gamepad2,
  minus: Minus,
  plus: Plus,
  collapsed: ChevronRight,
  expanded: ChevronDown,
  terminal: SquareTerminal,
};
export type IconName = keyof typeof ICONS;

const SVG = 'http://www.w3.org/2000/svg';

/** An icon as an <svg> of `doc` (pop-out windows have their own document). */
export function icon(doc: Document, name: IconName): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  const attrs: Record<string, string> = {
    viewBox: '0 0 24 24', width: '1em', height: '1em', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon',
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  for (const [tag, props] of ICONS[name]) {
    const child = doc.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(props)) if (v !== undefined) child.setAttribute(k, String(v));
    svg.append(child);
  }
  return svg;
}

/** Icon + one word (empty for an icon-only button, which then keeps `tip` as its accessible name) + tooltip. */
export function setLabel(button: HTMLElement, name: IconName, word: string, tip: string): void {
  const doc = button.ownerDocument;
  const parts: Node[] = [icon(doc, name)];
  if (word) {
    const text = doc.createElement('span');
    text.textContent = word;
    parts.push(text);
    button.removeAttribute('aria-label');
  } else {
    button.setAttribute('aria-label', tip);
  }
  button.replaceChildren(...parts);
  button.title = tip;
}
