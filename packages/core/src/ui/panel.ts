/**
 * Controls panel (right, under the 3D view): the exercise's manual-control pad
 * if it has one, then one line per actuator (−, a slider, + and/or a number
 * box for typing an exact angle, the actual angle), Restart/Pause.
 */
import type { ActuatorInfo } from '../engine/sim';
import type { ControlInput, Units } from '../exercise/manifest';
import { fromRadians, toRadians } from '../exercise/units';
import { setLabel } from './icons';

export interface PanelContent {
  actuators: ActuatorInfo[];
  units: Units;
  hide: string[];
  labels: Record<string, string>;
  /** Current ctrl (rad) per actuator, for initial slider positions. */
  ctrl: Record<string, number>;
  /** Which controls to show per actuator. */
  input: ControlInput;
  /** Keyboard keys per actuator (e.g. "Q/A"), shown next to its label. */
  keys?: Record<string, string>;
}

export interface PanelHandlers {
  onCtrl(name: string, rad: number): void;
  onReset(): void;
  onPauseToggle(): void;
}

export function formatAngle(rad: number, units: Units): string {
  return units === 'deg' ? `${boxText(rad, units)}°` : `${boxText(rad, units)} rad`;
}

/** The number shown in an angle box (no unit). */
function boxText(rad: number, units: Units): string {
  return fromRadians(rad, units).toFixed(units === 'deg' ? 1 : 3);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A round step near 1% of a range: 1, 2 or 5 times a power of ten. */
export function niceStep(range: number): number {
  const raw = range / 100;
  if (!(raw > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

/** One actuator's controls: what show() keeps to move them from outside. */
interface Control { min: number; max: number; set(rad: number): void; get(): number }

export class Panel {
  private readonly slidersEl = el('div', { id: 'sliders', class: 'sliders' });
  private readonly pauseBtn = el('button', { id: 'pause', type: 'button' });
  private readonly readouts: Array<{ el: HTMLElement; joint: string }> = [];
  private readonly controls = new Map<string, Control>();
  private units: Units = 'deg';
  private readonly drivenNote = el('p', { class: 'driven-note', hidden: '' }, 'Python is driving the robot');
  private driven = false;
  private pad: HTMLElement | null = null;

  constructor(private readonly root: HTMLElement, private readonly handlers: PanelHandlers) {
    const resetBtn = el('button', { id: 'reset', type: 'button' });
    setLabel(resetBtn, 'restart', 'Restart', 'Restart the simulation from the start');
    this.setPaused(false);
    resetBtn.addEventListener('click', () => handlers.onReset());
    this.pauseBtn.addEventListener('click', () => handlers.onPauseToggle());
    const buttons = el('div', { class: 'buttons' });
    buttons.append(resetBtn, this.pauseBtn);
    root.replaceChildren(el('h2', { class: 'controls-heading' }, 'CONTROLS'), this.drivenNote, this.slidersEl, buttons);
  }

  /** The exercise's manual-control pad, above the sliders (null: none). */
  setPad(pad: HTMLElement | null): void {
    this.pad?.remove();
    this.pad = pad;
    if (pad) this.root.insertBefore(pad, this.slidersEl);
  }

  show(c: PanelContent): void {
    this.units = c.units;
    this.slidersEl.replaceChildren();
    this.controls.clear();
    this.readouts.length = 0;

    const visible = c.actuators.filter((a) => !c.hide.includes(a.name));
    if (visible.length === 0) {
      if (!this.pad) this.slidersEl.append(el('p', { class: 'empty' }, 'This scene has no actuators to control.'));
      this.setDriven(this.driven);
      return;
    }
    for (const a of visible) this.slidersEl.append(this.row(a, c));
    this.setDriven(this.driven);
  }

  /** Move a joint by `deltaRad` from where it is commanded (keyboard keys); ignored while Python drives. */
  nudge(name: string, deltaRad: number): void {
    const control = this.controls.get(name);
    if (!control || this.driven) return;
    const rad = Math.min(control.max, Math.max(control.min, control.get() + deltaRad));
    control.set(rad);
    this.handlers.onCtrl(name, rad);
  }

  private row(a: ActuatorInfo, c: PanelContent): HTMLElement {
    const label = c.labels[a.name] ?? a.name;
    const id = `slider-${a.name}`;
    const min = fromRadians(a.ctrlMin, c.units);
    const max = fromRadians(a.ctrlMax, c.units);
    const stepSize = niceStep(max - min);
    const start = c.ctrl[a.name] ?? 0;
    const unit = c.units === 'deg' ? '°' : 'rad';
    const row = el('div', { class: 'slider-row' });

    const slider = c.input === 'boxes' ? null : el('input', {
      id, type: 'range', step: 'any', min: String(min), max: String(max), 'data-actuator': a.name,
    });
    const box = c.input === 'sliders' ? null : el('input', {
      type: 'number',
      class: 'angle-box',
      inputmode: 'decimal',
      step: c.units === 'deg' ? '0.1' : '0.01',
      min: String(min),
      max: String(max),
      'data-angle': a.name,
      'aria-label': `${label} angle in ${c.units === 'deg' ? 'degrees' : 'radians'}`,
    });
    // With a box, the box shows the commanded value; sliders alone keep a read-only label.
    const output = box ? null : el('output', { for: id, 'data-value': a.name }, formatAngle(start, c.units));
    const readout = el('span', { class: 'readout', 'data-readout': a.name, title: 'actual joint angle' }, '—');

    let commanded = start;
    const show = (rad: number) => {
      commanded = rad;
      if (slider) slider.value = String(fromRadians(rad, this.units));
      if (box) box.value = boxText(rad, this.units);
      if (output) output.textContent = formatAngle(rad, this.units);
    };
    const send = (rad: number) => {
      const clamped = Math.min(a.ctrlMax, Math.max(a.ctrlMin, rad));
      show(clamped);
      this.handlers.onCtrl(a.name, clamped);
    };
    const stepBy = (steps: number) => send(toRadians(fromRadians(commanded, this.units) + steps * stepSize, this.units));

    slider?.addEventListener('input', () => {
      commanded = toRadians(Number(slider.value), this.units);
      if (box) box.value = boxText(commanded, this.units);
      if (output) output.textContent = formatAngle(commanded, this.units);
      this.handlers.onCtrl(a.name, commanded);
    });
    slider?.addEventListener('wheel', (e) => {
      if (slider.disabled || e.deltaY === 0) return;
      e.preventDefault();
      stepBy(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    slider?.addEventListener('dblclick', () => { if (!slider.disabled) send(start); });
    // 'change' fires on Enter, on leaving the box and on arrow-key steps, not on every keystroke.
    box?.addEventListener('change', () => {
      const typed = box.value.trim() === '' ? Number.NaN : Number(box.value);
      if (Number.isFinite(typed)) send(toRadians(typed, this.units));
      else show(commanded);
    });
    show(start);

    const stepText = `${Number(stepSize.toPrecision(3))}${c.units === 'deg' ? '°' : ' rad'}`;
    const stepButton = (dir: 'minus' | 'plus') => {
      const b = el('button', { type: 'button', class: 'step', 'data-step': dir, 'data-for': a.name });
      setLabel(b, dir, '', `${dir === 'plus' ? '+' : '−'}${stepText}`);
      b.addEventListener('click', () => stepBy(dir === 'plus' ? 1 : -1));
      return b;
    };
    const name = el('label', slider ? { for: id } : {}, label);
    name.title = slider ? `${label}: drag, scroll or use − / +; double-click to reset` : label;
    const keys = c.keys?.[a.name];
    if (keys) name.append(el('kbd', { class: 'key-hint', title: `Keys ${keys}` }, keys));
    row.append(name);
    if (slider) row.append(stepButton('minus'), slider, stepButton('plus'));
    else row.append(el('span', { class: 'no-slider' }));
    if (box) {
      const field = el('span', { class: 'angle-field' });
      field.append(box, el('span', { class: 'unit' }, unit));
      row.append(field);
    }
    if (output) row.append(output);
    row.append(readout);
    this.controls.set(a.name, { min: a.ctrlMin, max: a.ctrlMax, set: show, get: () => commanded });
    if (a.joint) this.readouts.push({ el: readout, joint: a.joint });
    return row;
  }

  /** While a Python program runs, the sliders and boxes are read-only readouts. */
  setDriven(driven: boolean): void {
    this.driven = driven;
    this.drivenNote.hidden = !driven || this.pad !== null; // a pad shows its own note
    this.slidersEl.classList.toggle('driven', driven);
    for (const input of this.slidersEl.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')) input.disabled = driven;
  }

  /** Actual joint positions (rad), shown next to each slider. */
  setJoints(joints: Record<string, number>): void {
    for (const { el: node, joint } of this.readouts) {
      const v = joints[joint];
      node.textContent = v === undefined ? '—' : formatAngle(v, this.units);
    }
  }

  /** Move sliders and boxes to ctrl values set elsewhere (e.g. after Reset). */
  setCtrl(ctrl: Record<string, number>): void {
    for (const [name, control] of this.controls) {
      const rad = ctrl[name];
      if (rad !== undefined) control.set(rad);
    }
  }

  setPaused(paused: boolean): void {
    if (paused) setLabel(this.pauseBtn, 'play', 'Resume', 'Resume the simulation');
    else setLabel(this.pauseBtn, 'pause', 'Pause', 'Pause the simulation');
  }
}
