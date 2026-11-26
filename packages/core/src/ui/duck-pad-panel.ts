/**
 * The on-screen Microduck pad: two sticks, the D-pad (the lit arrow is the stick mode), A, B,
 * Start and Select, plus the real pad's other controls listed with what they do on the robot.
 * Buttons count as held keyboard keys, so the keyboard, the screen and a gamepad feed one input.
 */
import type { BrainStatus } from '../brains/microduck/brain';
import type { DuckButton, DuckMode } from '../pad/duck';
import { DUCK_KEYS, type HeldKeys } from '../pad/keys';
import { Stick } from './stick';

const MODE_NAMES: Record<DuckMode, string> = { drive: 'Move', head: 'Head', head_drive: 'Head + move', body_pose: 'Body + head' };
const MODE_ARROW: Record<DuckMode, DuckButton> = { drive: 'left', head: 'up', head_drive: 'right', body_pose: 'down' };
const POWER: Record<BrainStatus['mode'], string> = { limp: 'Torque off', home: 'Home', policy: 'Policy on', resting: 'Resting' };
const INERT: Array<[string, string]> = [
  ['X  Y  LB  RB', 'free buttons (skills can be bound to them on the robot)'],
  ['RT  LT', 'mouth and sounds on the robot; this model has no mouth servo'],
  ['Home', 'the flashlight on the robot'],
];
const HINT = 'WASD left stick · arrows right stick · I J K L D-pad · R = A · G = B · Enter = Start · hold Backspace = Select';
const DRIVEN = 'Your program is driving: manual control is off until it stops.';

export class DuckPadPanel {
  readonly element: HTMLElement;
  private readonly leftStick: Stick;
  private readonly rightStick: Stick;
  private readonly buttons = new Map<DuckButton, HTMLButtonElement>();
  private readonly status: HTMLElement;
  private readonly note: HTMLElement;

  constructor(doc: Document, private readonly keys: HeldKeys) {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) => {
      const node = doc.createElement(tag);
      node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    this.element = el('div', 'pad duck-pad');
    this.note = el('p', 'pad-note', DRIVEN);
    this.note.hidden = true;
    this.leftStick = new Stick(doc, 'Left stick');
    this.rightStick = new Stick(doc, 'Right stick');
    const codeOf = new Map(DUCK_KEYS.map(([code, b]) => [b, code]));
    const button = (b: DuckButton, glyph: string, title: string, col?: number) => {
      const code = codeOf.get(b)!;
      const node = el('button', 'pad-key', glyph);
      node.type = 'button';
      node.tabIndex = -1;
      node.dataset.duck = b;
      node.title = title;
      if (col) node.style.gridColumn = String(col);
      node.addEventListener('pointerdown', (e) => {
        (node as Partial<HTMLButtonElement>).setPointerCapture?.call(node, (e as PointerEvent).pointerId);
        this.keys.press(code);
        navigator.vibrate?.(10);
      });
      for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) node.addEventListener(type, () => this.keys.release(code));
      this.buttons.set(b, node);
      return node;
    };
    const dpad = el('div', 'pad-cluster');
    dpad.append(
      button('up', '▲', 'Head mode (I)', 2), button('left', '◀', 'Move mode (J)', 1),
      button('right', '▶', 'Head + move mode (L)', 3), button('down', '▼', 'Body + head mode (K)', 2),
    );
    const face = el('div', 'duck-face');
    face.append(button('A', 'A', 'Sit / stand (R)'), button('B', 'B', 'Ground pick (G)'));
    const system = el('div', 'duck-system');
    system.append(
      button('select', 'Select', 'Hold 2–4 s: rest; hold 4 s: shut down (Backspace)'),
      button('start', 'Start', 'Tap: torque on, then policy on/off; hold 1.5 s: home (Enter)'),
    );
    const body = el('div', 'pad-body');
    body.append(this.leftStick.element, dpad, face, this.rightStick.element);
    this.status = el('div', 'pad-readout');
    const inert = el('ul', 'duck-inert');
    for (const [name, what] of INERT) inert.append(el('li', '', `${name}: ${what}`));
    this.element.append(this.note, body, system, this.status, inert, el('div', 'pad-hint', HINT));
  }

  get left(): { x: number; y: number } {
    return this.leftStick.value;
  }

  get right(): { x: number; y: number } {
    return this.rightStick.value;
  }

  /** Each frame: light up held buttons and the mode's arrow, and show the brain's state. */
  refresh(mode: DuckMode, status: BrainStatus | null, held: ReadonlySet<DuckButton>, note = ''): void {
    for (const [b, node] of this.buttons) {
      node.classList.toggle('held', held.has(b));
      node.classList.toggle('mode', b === MODE_ARROW[mode]);
    }
    const text = (status
      ? `${POWER[status.mode]}${status.driving ? ` · ${status.driving}` : ''} · ${MODE_NAMES[mode]} — ${status.message}`
      : `${MODE_NAMES[mode]} — the policies are not loaded.`) + note;
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  setDriven(on: boolean): void {
    this.element.classList.toggle('driven', on);
    this.note.hidden = !on;
    for (const node of this.buttons.values()) node.disabled = on;
    this.leftStick.setDisabled(on);
    this.rightStick.setDisabled(on);
  }
}
