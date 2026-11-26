/**
 * Task 0's automatic checks (eLSI-Sprint, ungraded): what the Uno's pins do
 * while the program runs, and what the code uses. Each check is a line of the
 * CHECKS list under the serial monitor that ticks itself (live, while the
 * participant presses the buttons), and "Check my code" runs the program from
 * the top while AUTO_PRESSES presses the buttons, then shows the verdict.
 *
 *   blink-api        Task 0.1: D13 on 2 s, off 2 s, with pinMode/digitalWrite
 *   blink-registers  Task 0.2: the same with DDRB/PORTB and bit masks only
 *   masking          Task 0.3: buttons D4..D7 light LEDs D8..D11 while D13
 *                    keeps blinking 1 s / 1 s: changing some bits of a port
 *                    without disturbing the others
 */
export const CHECK_KINDS = ['blink-api', 'blink-registers', 'masking'] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

export type CheckState = 'waiting' | 'pass' | 'fail';
export interface CheckItem { id: string; label: string; state: CheckState; detail: string }

/** "Check my code": press these buttons (pin bit mask held from `at` seconds) and watch until DURATION. */
export const AUTO_PRESSES: Array<{ at: number; held: number }> = [
  { at: 0, held: 0 },
  { at: 2.3, held: 1 << 4 },
  { at: 3.1, held: 0 },
  { at: 3.9, held: 1 << 5 },
  { at: 4.7, held: 0 },
  { at: 5.5, held: 1 << 6 },
  { at: 6.3, held: 0 },
  { at: 7.1, held: 1 << 7 },
  { at: 7.9, held: 0 },
  { at: 8.7, held: (1 << 4) | (1 << 7) },
  { at: 9.5, held: 0xf0 },
  { at: 10.3, held: 0 },
];
export const AUTO_DURATION: Record<CheckKind, number> = { 'blink-api': 11, 'blink-registers': 11, masking: 12 };

const LED_PINS = [8, 9, 10, 11];
const BUTTON_PINS = [4, 5, 6, 7];
/** A phase of the blink may be this far from its target. */
const TOLERANCE = 0.1;
/** An LED may follow its button this late (the program's loop and delay(1)). */
const FOLLOW_LAG = 0.05;

/** The code without comments and string contents, so a commented-out hint does not count. */
export function stripComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
}

interface Phase { level: boolean; start: number; end: number }

/** The complete on/off phases of one pin (the first one, cut by power-on, is left out). */
class PhaseTracker {
  private level: boolean | null = null;
  private since = 0;
  private seenEdge = false;
  readonly phases: Phase[] = [];
  everHigh = false;

  observe(t: number, high: boolean): void {
    if (high) this.everHigh = true;
    if (this.level === null) {
      this.level = high;
      this.since = t;
      return;
    }
    if (high === this.level) return;
    if (this.seenEdge) this.phases.push({ level: this.level, start: this.since, end: t });
    this.seenEdge = true;
    this.level = high;
    this.since = t;
  }

  durations(level: boolean): number[] {
    return this.phases.filter((p) => p.level === level).map((p) => p.end - p.start);
  }
}

function timingItem(id: string, label: string, durations: number[], target: number): CheckItem {
  if (!durations.length) return { id, label, state: 'waiting', detail: 'not seen yet' };
  const last = durations[durations.length - 1];
  const ok = Math.abs(last - target) <= TOLERANCE;
  return { id, label, state: ok ? 'pass' : 'fail', detail: `last one: ${last.toFixed(2)} s (want ${target.toFixed(1)} ± ${TOLERANCE} s)` };
}

function codeItem(id: string, label: string, ok: boolean, why: string): CheckItem {
  return { id, label, state: ok ? 'pass' : 'fail', detail: ok ? '' : why };
}

export class Task0Checker {
  private readonly d13 = new PhaseTracker();
  private readonly code: string;
  private time = 0;
  /** Masking: per button, whether it was pressed and its LED followed; and the first mismatch. */
  private readonly followed = new Set<number>();
  private readonly mismatchSince = new Map<number, number>();
  private mismatch = '';
  private otherPinsHigh = '';
  /** Masking: D13's phases that overlapped a button press. */
  private pressedDuring: Array<{ start: number; end: number }> = [];
  private pressedNow = false;
  private pressStart = 0;

  constructor(readonly kind: CheckKind, code: string) {
    this.code = stripComments(code);
  }

  /** One simulated millisecond: pin levels (0..1, Arduino numbering) and the buttons held (bit n = pin n). */
  observe(t: number, pins: ArrayLike<number>, held: number): void {
    this.time = t;
    const high = (pin: number) => pins[pin] > 0.5;
    this.d13.observe(t, high(13));
    if (this.kind !== 'masking') {
      if (!this.otherPinsHigh) {
        const stray = LED_PINS.concat(12).filter(high);
        if (stray.length) this.otherPinsHigh = `D${stray.join(', D')} went high at ${t.toFixed(2)} s`;
      }
      return;
    }
    const anyHeld = (held & 0xf0) !== 0;
    if (anyHeld && !this.pressedNow) this.pressStart = t;
    if (!anyHeld && this.pressedNow) this.pressedDuring.push({ start: this.pressStart, end: t });
    this.pressedNow = anyHeld;
    LED_PINS.forEach((led, k) => {
      const want = ((held >> BUTTON_PINS[k]) & 1) === 1;
      if (high(led) === want) {
        this.mismatchSince.delete(led);
        if (want) this.followed.add(k);
        return;
      }
      const since = this.mismatchSince.get(led) ?? t;
      this.mismatchSince.set(led, since);
      if (!this.mismatch && t - since > FOLLOW_LAG) {
        this.mismatch = `at ${since.toFixed(2)} s D${led} was ${high(led) ? 'on' : 'off'} while the D${BUTTON_PINS[k]} button was ${want ? 'pressed' : 'released'}`;
      }
    });
  }

  items(): CheckItem[] {
    const c = this.code;
    const usesApi = /\bpinMode\s*\(/.test(c) && /\bdigitalWrite\s*\(/.test(c);
    const usesRegs = (reg: string) => new RegExp(`\\b${reg}\\b`).test(c);
    const noApi = !/\b(pinMode|digitalWrite|digitalRead)\s*\(/.test(c);
    const setsBit = (reg: string) => new RegExp(`\\b${reg}\\s*\\|=`).test(c);
    const clearsBit = (reg: string) => new RegExp(`\\b${reg}\\s*&=\\s*~`).test(c);
    if (this.kind === 'blink-api' || this.kind === 'blink-registers') {
      const items: CheckItem[] = [
        { id: 'lights', label: 'The L LED (D13) turns on', state: this.d13.everHigh ? 'pass' : 'waiting', detail: this.d13.everHigh ? '' : 'D13 has not gone high yet' },
        timingItem('on', 'On for 2 s', this.d13.durations(true), 2),
        timingItem('off', 'Off for 2 s', this.d13.durations(false), 2),
        this.keepsBlinking(2),
      ];
      if (this.kind === 'blink-api') {
        items.push(codeItem('api', 'Uses pinMode() and digitalWrite()', usesApi, 'set the pin up with pinMode() and switch it with digitalWrite()'));
      } else {
        items.push(codeItem('registers', 'Uses DDRB and PORTB (no pinMode/digitalWrite)', usesRegs('DDRB') && usesRegs('PORTB') && noApi, 'use the DDRB and PORTB registers instead of the Arduino functions'));
        items.push(codeItem('masks', 'Sets PB5 with |= and clears it with &= ~', setsBit('PORTB') && clearsBit('PORTB'), 'turn the LED on with PORTB |= ... and off with PORTB &= ~...'));
        items.push({ id: 'only-pb5', label: 'Changes only PB5 (D8-D12 stay low)', state: this.otherPinsHigh ? 'fail' : 'pass', detail: this.otherPinsHigh });
      }
      return items;
    }
    // masking
    const buttonsOk = this.followed.size === 4 && !this.mismatch;
    const items: CheckItem[] = [
      {
        id: 'buttons', label: 'Each button D4-D7 lights only its LED D8-D11',
        state: this.mismatch ? 'fail' : buttonsOk ? 'pass' : 'waiting',
        detail: this.mismatch || (buttonsOk ? '' : `buttons seen working: ${[...this.followed].sort().map((k) => `D${BUTTON_PINS[k]}`).join(', ') || 'none yet'} (press each one)`),
      },
      timingItem('on', 'D13 on for 1 s', this.d13.durations(true), 1),
      timingItem('off', 'D13 off for 1 s', this.d13.durations(false), 1),
      this.blinkUndisturbed(),
      codeItem('registers', 'Reads PIND and writes PORTB (no Arduino pin functions)', usesRegs('PIND') && usesRegs('PORTB') && noApi, 'read the buttons from PIND and drive the LEDs through PORTB'),
      codeItem('pullups', 'Turns on the pull-ups with PORTD |=', setsBit('PORTD'), 'a released button is not connected to anything: set PORTD bits 4-7 to turn on their pull-ups'),
    ];
    return items;
  }

  /** Every complete phase on time, at least `n` of each. */
  private keepsBlinking(n: number, target = 2): CheckItem {
    const on = this.d13.durations(true);
    const off = this.d13.durations(false);
    const label = 'Keeps blinking on time';
    if (on.length < n || off.length < n) return { id: 'keeps', label, state: 'waiting', detail: `${Math.min(on.length, off.length)} of ${n} full blinks seen` };
    const bad = [...on, ...off].find((d) => Math.abs(d - target) > TOLERANCE);
    return { id: 'keeps', label, state: bad === undefined ? 'pass' : 'fail', detail: bad === undefined ? '' : `one phase lasted ${bad.toFixed(2)} s` };
  }

  /** Masking: D13 keeps 1 s / 1 s even in phases while buttons are pressed. */
  private blinkUndisturbed(): CheckItem {
    const label = 'D13 keeps blinking while buttons are pressed';
    const presses = this.pressedNow ? [...this.pressedDuring, { start: this.pressStart, end: this.time }] : this.pressedDuring;
    const overlapping = this.d13.phases.filter((p) => presses.some((q) => q.start < p.end && q.end > p.start));
    if (!overlapping.length) return { id: 'undisturbed', label, state: 'waiting', detail: 'press a button while D13 blinks' };
    const bad = overlapping.find((p) => Math.abs(p.end - p.start - 1) > TOLERANCE);
    return { id: 'undisturbed', label, state: bad ? 'fail' : 'pass', detail: bad ? `a phase lasted ${(bad.end - bad.start).toFixed(2)} s while a button was held` : '' };
  }
}
