/**
 * The Spark's joystick and IR remote, from the keyboard: arrow keys and
 * Enter are the joystick, 0-9 the remote's digits (never while typing in the
 * editor, terminal or a text box). Holding a remote key sends NEC repeat
 * codes, like the real remote. What the robot's sensors read is not shown:
 * the program prints it to the serial monitor, as on the real robot.
 */
import { isTyping } from '../pad/keys';
import { IR_KEYS, JOYSTICK, type JoystickKey } from '../firmware/protocol';

export interface BoardKeysHandlers {
  onJoystick(bits: number): void;
  /** A remote key: its first frame, then (while held) NEC repeat codes. */
  onIr(command: number, repeat: boolean): void;
}

/** NEC sends a repeat code every 108 ms while a key is held. */
const IR_REPEAT_MS = 108;
const KEY_JOY: Record<string, JoystickKey> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'center', NumpadEnter: 'center' };

/** The remote command for a digit key (Digit0-9, Numpad0-9), if it is one. */
function irCommand(code: string): number | undefined {
  const digit = /^(Digit|Numpad)(\d)$/.exec(code)?.[2];
  return digit === undefined ? undefined : IR_KEYS.find(([label]) => label === digit)?.[1];
}

export class BoardKeys {
  private joystick = 0;
  /** The remote key held now and its repeat timer. */
  private irHeld: { command: number; timer: ReturnType<typeof setInterval> } | null = null;
  private readonly detachKeys: Array<() => void> = [];

  constructor(private readonly handlers: BoardKeysHandlers) {}

  /** Listen in `win` (the page, or the pop-out holding the 3D view). */
  attach(win: Window): void {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const joy = KEY_JOY[e.code];
      if (joy) {
        e.preventDefault();
        if (!e.repeat) this.pressJoystick(joy, true);
        return;
      }
      const command = irCommand(e.code);
      if (command !== undefined && !e.repeat) {
        e.preventDefault();
        this.holdIr(command);
      }
    };
    const up = (e: KeyboardEvent) => {
      const joy = KEY_JOY[e.code];
      if (joy) this.pressJoystick(joy, false);
      const command = irCommand(e.code);
      if (command !== undefined) this.releaseIr(command);
    };
    const blur = () => this.releaseAll();
    win.addEventListener('keydown', down);
    win.addEventListener('keyup', up);
    win.addEventListener('blur', blur);
    this.detachKeys.push(() => {
      win.removeEventListener('keydown', down);
      win.removeEventListener('keyup', up);
      win.removeEventListener('blur', blur);
    });
  }

  /** The exercise changed: stop listening and let go of everything. */
  dispose(): void {
    for (const off of this.detachKeys.splice(0)) off();
    this.releaseAll();
  }

  private pressJoystick(key: JoystickKey, down: boolean): void {
    const before = this.joystick;
    this.joystick = down ? this.joystick | JOYSTICK[key] : this.joystick & ~JOYSTICK[key];
    if (this.joystick !== before) this.handlers.onJoystick(this.joystick);
  }

  private holdIr(command: number): void {
    if (this.irHeld) this.releaseIr(this.irHeld.command);
    this.handlers.onIr(command, false);
    this.irHeld = { command, timer: setInterval(() => this.handlers.onIr(command, true), IR_REPEAT_MS) };
  }

  private releaseIr(command: number): void {
    if (this.irHeld?.command !== command) return;
    clearInterval(this.irHeld.timer);
    this.irHeld = null;
  }

  private releaseAll(): void {
    if (this.irHeld) this.releaseIr(this.irHeld.command);
    for (const key of Object.keys(JOYSTICK) as JoystickKey[]) this.pressJoystick(key, false);
  }
}
