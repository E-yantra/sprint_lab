/**
 * The push buttons on the Uno's breadboard (D4..D7): a row of on-screen
 * buttons over the 3D view, held down with the mouse or a finger, and the
 * keyboard keys 4-7 (never while typing in the editor, terminal or a text box).
 * A held button pulls its pin to GND, as on the real breadboard.
 */
import { isTyping } from '../pad/keys';
import { UNO_BUTTON_PINS, type UnoButton } from '../firmware/uno';

export interface UnoButtonsHandlers {
  onPress(pin: UnoButton, down: boolean): void;
}

const KEY_PIN: Record<string, UnoButton> = { Digit4: 4, Digit5: 5, Digit6: 6, Digit7: 7, Numpad4: 4, Numpad5: 5, Numpad6: 6, Numpad7: 7 };

export class UnoButtons {
  readonly element: HTMLElement;
  private readonly buttons = new Map<UnoButton, HTMLButtonElement>();
  private readonly held = new Set<UnoButton>();
  private readonly detach: Array<() => void> = [];

  constructor(doc: Document, private readonly handlers: UnoButtonsHandlers) {
    this.element = doc.createElement('div');
    this.element.className = 'uno-buttons';
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', 'Breadboard push buttons');
    for (const pin of UNO_BUTTON_PINS) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'uno-button';
      b.dataset.pin = String(pin);
      b.title = `Push button on D${pin} (PD${pin}) - hold, or hold key ${pin}`;
      b.setAttribute('aria-pressed', 'false');
      b.innerHTML = `<span class="uno-button-cap" aria-hidden="true"></span><span class="uno-button-label">D${pin}</span><kbd>${pin}</kbd>`;
      const down = (e: PointerEvent) => {
        e.preventDefault();
        b.setPointerCapture?.(e.pointerId);
        this.set(pin, true);
      };
      const up = () => this.set(pin, false);
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
      this.buttons.set(pin, b);
      this.element.append(b);
    }
  }

  /** Listen for keys 4-7 in `win` (the page, or the pop-out holding the 3D view). */
  attach(win: Window): void {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const pin = KEY_PIN[e.code];
      if (pin === undefined) return;
      e.preventDefault();
      if (!e.repeat) this.set(pin, true);
    };
    const up = (e: KeyboardEvent) => {
      const pin = KEY_PIN[e.code];
      if (pin !== undefined) this.set(pin, false);
    };
    const blur = () => this.releaseAll();
    win.addEventListener('keydown', down);
    win.addEventListener('keyup', up);
    win.addEventListener('blur', blur);
    this.detach.push(() => {
      win.removeEventListener('keydown', down);
      win.removeEventListener('keyup', up);
      win.removeEventListener('blur', blur);
    });
  }

  dispose(): void {
    for (const off of this.detach.splice(0)) off();
    this.releaseAll();
    this.element.remove();
  }

  private set(pin: UnoButton, down: boolean): void {
    if (this.held.has(pin) === down) return;
    if (down) this.held.add(pin);
    else this.held.delete(pin);
    const b = this.buttons.get(pin);
    b?.classList.toggle('held', down);
    b?.setAttribute('aria-pressed', String(down));
    this.handlers.onPress(pin, down);
  }

  private releaseAll(): void {
    for (const pin of [...this.held]) this.set(pin, false);
  }
}
