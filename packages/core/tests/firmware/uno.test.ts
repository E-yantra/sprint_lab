/**
 * The bare Arduino Uno on a breadboard (board kind 1, eLSI-Sprint Task 0):
 * none of the Spark's chips answer, the host's push buttons drive D4..D7,
 * and the LED pins (D8..D11, D13) show what the program writes to PORTB.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { FirmwareCompiler } from '../../src/firmware/compile';
import { clangAvailable, nodeCompiler } from './node-clang';
import { runBoard } from './node-board';

const UNO = 1;
const bit = (pin: number) => 1 << pin;
/** Pin level at millisecond `ms` of a run. */
const high = (levels: number[], ms: number, pin: number) => ((levels[ms] >>> pin) & 1) === 1;

describe.skipIf(!clangAvailable)('the Uno breadboard board', () => {
  let compiler: FirmwareCompiler;
  beforeAll(async () => {
    ({ compiler } = await nodeCompiler());
  }, 300_000);

  it('blinks the L LED on D13 with the Arduino API: 2 s on, 2 s off', async () => {
    const { wasm } = await compiler.build({
      'main.ino': 'void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); delay(2000); digitalWrite(13, LOW); delay(2000); }\n',
    });
    const { levels, crash } = await runBoard(wasm, 4500, { boardKind: UNO });
    expect(crash).toBeUndefined();
    expect(high(levels!, 1000, 13)).toBe(true);
    expect(high(levels!, 3000, 13)).toBe(false);
    expect(high(levels!, 4200, 13)).toBe(true);
  });

  it('reads push buttons on PD4..PD7 through PIND with the pull-ups on, and masks them onto PB0..PB3', async () => {
    const { wasm } = await compiler.build({
      'main.ino': `
        void setup() {
          DDRB |= 0x0F;           // PB0..PB3 (D8..D11): LEDs
          DDRD &= ~0xF0;          // PD4..PD7 (D4..D7): buttons
          PORTD |= 0xF0;          // pull-ups
        }
        void loop() {
          uint8_t pressed = (~PIND >> 4) & 0x0F;      // active low
          PORTB = (PORTB & 0xF0) | pressed;          // only the low nibble changes
          delay(1);
        }`,
    });
    const { levels, crash } = await runBoard(wasm, 400, {
      boardKind: UNO,
      inputs: [
        { at: 100, extDrive: bit(5), extLevel: 0 },          // press the D5 button
        { at: 200, extDrive: bit(4) | bit(7), extLevel: 0 }, // D4 and D7
        { at: 300, extDrive: 0, extLevel: 0 },               // release all
      ],
    });
    expect(crash).toBeUndefined();
    const leds = (ms: number) => [8, 9, 10, 11].map((p) => (high(levels!, ms, p) ? 1 : 0)).join('');
    expect(leds(50)).toBe('0000');
    expect(leds(150)).toBe('0100'); // D5 -> PB1 (D9)
    expect(leds(250)).toBe('1001'); // D4 -> PB0, D7 -> PB3
    expect(leds(350)).toBe('0000');
  });

  it('has no line-sensor ADC, IR receiver or I2C devices: D11 is not driven and Wire finds nobody', async () => {
    const { wasm } = await compiler.build({
      'main.ino': `
        #include <Wire.h>
        void setup() {
          Serial.begin(115200);
          pinMode(10, OUTPUT); digitalWrite(10, LOW);   // would select the TLC1543 on a Spark
          pinMode(11, INPUT);                          // its DATA OUT
          Wire.begin();
          Wire.beginTransmission(0x20);
          Serial.print("pcf="); Serial.println(Wire.endTransmission());
          Serial.print("d11="); Serial.println(digitalRead(11));
          pinMode(11, INPUT_PULLUP);
          Serial.print("d11pu="); Serial.println(digitalRead(11));
        }
        void loop() {}`,
    });
    const uno = await runBoard(wasm, 50, { boardKind: UNO });
    expect(uno.serial).toMatch(/pcf=[1-4]\r\n/); // NACK: nothing at 0x20
    expect(uno.serial).toContain('d11=0\r\n');
    expect(uno.serial).toContain('d11pu=1\r\n');
    const bot = await runBoard(wasm, 50); // the same program on the Spark finds its PCF8574
    expect(bot.serial).toContain('pcf=0\r\n');
  });
});
