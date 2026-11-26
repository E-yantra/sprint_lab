import { describe, expect, it } from 'vitest';
import { stripComments, Task0Checker, type CheckItem } from '../../../src/firmware/checks';

/** Feed a checker `seconds` of 1 ms samples: `level(t)` gives pin levels, `held(t)` the buttons. */
function run(checker: Task0Checker, seconds: number, level: (t: number) => Record<number, boolean>, held: (t: number) => number = () => 0) {
  for (let ms = 0; ms <= seconds * 1000; ms += 1) {
    const t = ms / 1000;
    const pins = new Array(20).fill(0);
    for (const [pin, on] of Object.entries(level(t))) pins[Number(pin)] = on ? 1 : 0;
    checker.observe(t, pins, held(t));
  }
  return checker.items();
}
const state = (items: CheckItem[], id: string) => items.find((i) => i.id === id)?.state;
const blink = (period: number) => (t: number) => ({ 13: Math.floor(t / period) % 2 === 0 });

const API_CODE = 'void setup(){ pinMode(13, OUTPUT); }\nvoid loop(){ digitalWrite(13, HIGH); delay(2000); digitalWrite(13, LOW); delay(2000); }';
const REG_CODE = 'void setup(){ DDRB |= (1 << PB5); }\nvoid loop(){ PORTB |= (1 << PB5); delay(2000); PORTB &= ~(1 << PB5); delay(2000); }';
const MASK_CODE = 'void setup(){ DDRB |= 0x2F; DDRD &= ~0xF0; PORTD |= 0xF0; }\nvoid loop(){ uint8_t b = (~PIND >> 4) & 0x0F; PORTB = (PORTB & ~0x0F) | b; }';

describe('Task 0 checks', () => {
  it('passes a correct 2 s / 2 s blink written with the Arduino API', () => {
    const items = run(new Task0Checker('blink-api', API_CODE), 11, blink(2));
    expect(items.every((i) => i.state === 'pass')).toBe(true);
  });

  it('fails a blink that is 1 s / 1 s, and says how long it was', () => {
    const items = run(new Task0Checker('blink-api', API_CODE), 6, blink(1));
    expect(state(items, 'on')).toBe('fail');
    expect(items.find((i) => i.id === 'on')?.detail).toContain('1.00 s');
  });

  it('waits (does not fail) before a full phase was seen', () => {
    const items = run(new Task0Checker('blink-api', API_CODE), 1.5, blink(2));
    expect(state(items, 'lights')).toBe('pass');
    expect(state(items, 'on')).toBe('waiting');
    expect(state(items, 'keeps')).toBe('waiting');
  });

  it('does not count code that is only in comments (the starter\'s hints)', () => {
    const hinted = '// pinMode(13, OUTPUT);\n/* digitalWrite(13, HIGH); */ void setup(){} void loop(){}';
    expect(stripComments(hinted)).not.toMatch(/pinMode|digitalWrite/);
    expect(state(run(new Task0Checker('blink-api', hinted), 0.1, () => ({})), 'api')).toBe('fail');
  });

  it('Task 0.2 wants registers with bit masks and only PB5 changing', () => {
    expect(run(new Task0Checker('blink-registers', REG_CODE), 11, blink(2)).every((i) => i.state === 'pass')).toBe(true);
    const whole = 'void setup(){ DDRB = 0xFF; } void loop(){ PORTB = 0xFF; delay(2000); PORTB = 0; delay(2000); }';
    const items = run(new Task0Checker('blink-registers', whole), 5, (t) => ({ 13: t % 4 < 2, 8: t % 4 < 2 }));
    expect(state(items, 'masks')).toBe('fail');
    expect(state(items, 'only-pb5')).toBe('fail');
    expect(state(run(new Task0Checker('blink-registers', API_CODE), 0.1, () => ({})), 'registers')).toBe('fail');
  });

  it('Task 0.3 passes when each button lights its LED and D13 keeps a 1 s blink through the presses', () => {
    const held = (t: number) => (t > 2.3 && t < 3.1 ? 1 << 4 : t > 3.9 && t < 4.7 ? 1 << 5 : t > 5.5 && t < 6.3 ? 1 << 6 : t > 7.1 && t < 7.9 ? 1 << 7 : 0);
    const level = (t: number) => {
      const h = held(t);
      return { 13: Math.floor(t) % 2 === 0, 8: !!(h & 0x10), 9: !!(h & 0x20), 10: !!(h & 0x40), 11: !!(h & 0x80) };
    };
    const items = run(new Task0Checker('masking', MASK_CODE), 9, level, held);
    expect(items.filter((i) => i.state !== 'pass')).toEqual([]);
  });

  it('Task 0.3 fails when pressing a button resets the D13 blink (PORTB = ... overwrites PB5)', () => {
    const held = (t: number) => (t > 2.2 && t < 3.6 ? 1 << 4 : 0);
    // While D4 is held the program writes PORTB = 0x01: D13 is forced off for the whole press.
    const level = (t: number) => ({ 13: held(t) ? false : Math.floor(t) % 2 === 0, 8: !!held(t) });
    const items = run(new Task0Checker('masking', MASK_CODE), 6, level, held);
    expect(state(items, 'undisturbed')).toBe('fail');
  });

  it('Task 0.3 fails, naming the pin, when an LED does not follow its button', () => {
    const held = (t: number) => (t > 1 && t < 2 ? 1 << 5 : 0);
    const items = run(new Task0Checker('masking', MASK_CODE), 3, (t) => ({ 13: Math.floor(t) % 2 === 0, 8: !!held(t) }), held); // wrong LED
    const buttons = items.find((i) => i.id === 'buttons')!;
    expect(buttons.state).toBe('fail');
    expect(buttons.detail).toMatch(/D8 was on while the D4 button was released|D9 was off while the D5 button was pressed/);
  });
});
