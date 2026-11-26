/**
 * The on-screen pad under the 3D view: a joystick you drag (it springs back
 * when let go, like a game stick), buttons sized for thumbs that work like
 * the keyboard keys they show (the chip on each is the shortcut, hidden on
 * touch), a robot picker for multi-robot scenes, and a one-line readout.
 */
import type { HeldKeys } from '../pad/keys';
import type { PadKind } from '../pad/pad';
import { Stick } from './stick';

interface Key { code: string; glyph: string; name: string; col?: number }
/** Button clusters per pad, each a 3-column grid; col is the grid column (1-3). */
const CLUSTERS: Record<PadKind, Key[][]> = {
  drive: [[
    { code: 'KeyW', glyph: '▲', name: 'Forward', col: 2 }, { code: 'KeyA', glyph: '◀', name: 'Turn left', col: 1 }, { code: 'KeyS', glyph: '▼', name: 'Back', col: 2 }, { code: 'KeyD', glyph: '▶', name: 'Turn right', col: 3 },
  ]],
  omni: [[
    { code: 'KeyQ', glyph: '↺', name: 'Turn left', col: 1 }, { code: 'KeyW', glyph: '▲', name: 'Forward', col: 2 }, { code: 'KeyE', glyph: '↻', name: 'Turn right', col: 3 },
    { code: 'KeyA', glyph: '◀', name: 'Strafe left', col: 1 }, { code: 'KeyS', glyph: '▼', name: 'Back', col: 2 }, { code: 'KeyD', glyph: '▶', name: 'Strafe right', col: 3 },
  ]],
  car: [[
    { code: 'KeyW', glyph: '▲', name: 'Forward', col: 2 }, { code: 'KeyA', glyph: '◀', name: 'Steer left', col: 1 }, { code: 'KeyS', glyph: '▼', name: 'Back', col: 2 }, { code: 'KeyD', glyph: '▶', name: 'Steer right', col: 3 },
  ]],
  quad: [
    [{ code: 'KeyW', glyph: '▲', name: 'Tilt forward', col: 2 }, { code: 'KeyA', glyph: '◀', name: 'Tilt left', col: 1 }, { code: 'KeyS', glyph: '▼', name: 'Tilt back', col: 2 }, { code: 'KeyD', glyph: '▶', name: 'Tilt right', col: 3 }],
    [{ code: 'ArrowUp', glyph: '↑', name: 'Climb', col: 2 }, { code: 'ArrowLeft', glyph: '←', name: 'Turn left', col: 1 }, { code: 'ArrowDown', glyph: '↓', name: 'Descend', col: 2 }, { code: 'ArrowRight', glyph: '→', name: 'Turn right', col: 3 }],
  ],
};
/** The wide key under the clusters: Space stops the wheels, or levels the drone off. */
const SPACE_LABEL: Record<PadKind, string> = { drive: 'STOP', omni: 'STOP', quad: 'LEVEL', car: 'STOP' };
const HINTS: Record<PadKind, string> = {
  drive: 'W/S drive · A/D turn · drag the stick · Shift faster · Space stop',
  omni: 'W/S forward/back · A/D sideways · Q/E turn · Shift faster · Space stop',
  quad: 'W/S/A/D tilt · ↑/↓ climb · ←/→ turn · Shift faster · Space level off',
  car: 'Hold W/S to drive · A/D steer · drag the stick · Shift faster · Space stop',
};
const DRIVEN = 'Your program is driving: manual control is off until it stops.';

/** The chip text: the keyboard key a button stands for. */
function chipOf(code: string): string {
  if (code === 'Space') return 'SPACE';
  return code.startsWith('Arrow') ? code.slice(5) : code.slice(3);
}

export class PadPanel {
  readonly element: HTMLElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly picks: HTMLButtonElement[] = [];
  private readonly readout: HTMLElement;
  private readonly note: HTMLElement;
  private readonly joystick: Stick;

  constructor(doc: Document, kind: PadKind, private readonly keys: HeldKeys, robots: string[], handlers: { onSelect(i: number): void }) {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) => {
      const node = doc.createElement(tag);
      node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    this.element = el('div', 'pad');
    this.note = el('p', 'pad-note', DRIVEN);
    this.note.hidden = true;

    this.joystick = new Stick(doc, kind === 'quad' ? 'Drag to tilt the drone' : 'Drag to drive');

    const keysEl = el('div', 'pad-keys');
    for (const cluster of CLUSTERS[kind]) {
      const grid = el('div', 'pad-cluster');
      for (const k of cluster) grid.append(this.keyButton(doc, k, false));
      keysEl.append(grid);
    }
    keysEl.append(this.keyButton(doc, { code: 'Space', glyph: SPACE_LABEL[kind], name: kind === 'quad' ? 'Level off' : 'Stop' }, true));

    const body = el('div', 'pad-body');
    body.append(this.joystick.element, keysEl);
    this.readout = el('div', 'pad-readout');
    const hint = el('div', 'pad-hint', robots.length > 1 ? `${HINTS[kind]} · 1–${robots.length} pick a robot` : HINTS[kind]);
    this.element.append(this.note, body);
    if (robots.length > 1) {
      const picker = el('div', 'pad-robots', 'Robot');
      robots.forEach((name, i) => {
        const b = el('button', '', String(i + 1));
        b.type = 'button';
        b.title = `Drive ${name} (key ${i + 1})`;
        b.addEventListener('click', () => handlers.onSelect(i));
        this.picks.push(b);
        picker.append(b);
      });
      this.element.append(picker);
      this.setSelected(0);
    }
    this.element.append(this.readout, hint);
  }

  /** The joystick: x right, y up, each -1..1. */
  get stick(): { x: number; y: number } {
    return this.joystick.value;
  }

  setSelected(index: number): void {
    this.picks.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
  }

  /** Each frame: light up held keys and show the pad's readout. */
  refresh(readout: string): void {
    for (const b of this.buttons) b.classList.toggle('held', this.keys.has(b.dataset.code!));
    if (this.readout.textContent !== readout) this.readout.textContent = readout;
  }

  setDriven(driven: boolean): void {
    this.element.classList.toggle('driven', driven);
    this.note.hidden = !driven;
    for (const b of [...this.buttons, ...this.picks]) b.disabled = driven;
    this.joystick.setDisabled(driven);
  }

  private keyButton(doc: Document, k: Key, wide: boolean): HTMLButtonElement {
    const b = doc.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.dataset.code = k.code;
    b.title = `${k.name} (${chipOf(k.code)})`;
    b.className = wide ? 'pad-key pad-space' : 'pad-key';
    if (k.col) b.style.gridColumn = String(k.col);
    const glyph = doc.createElement('span');
    glyph.textContent = k.glyph;
    const chip = doc.createElement('span');
    chip.className = 'chip';
    chip.textContent = chipOf(k.code);
    b.append(glyph, chip);
    const release = () => this.keys.release(k.code);
    b.addEventListener('pointerdown', (e) => {
      (b as Partial<HTMLButtonElement>).setPointerCapture?.call(b, (e as PointerEvent).pointerId);
      this.keys.press(k.code);
      navigator.vibrate?.(10);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) b.addEventListener(type, release);
    this.buttons.push(b);
    return b;
  }
}
