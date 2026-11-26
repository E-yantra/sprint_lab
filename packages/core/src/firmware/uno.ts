/**
 * A bare Arduino Uno on a breadboard (eLSI-Sprint Task 0): LEDs on D8..D11
 * (PB0..PB3) and the board's own L LED on D13 (PB5), each through a resistor
 * to GND, so a high pin lights it; push buttons on D4..D7 (PD4..PD7), each to
 * GND, so a pressed button reads low (with the pin's pull-up on) and a
 * released one is not driven at all.
 *
 * The scene must be robots/uno/breadboard/scene.xml: geoms led_d8..led_d11,
 * led_d13 and btn_d4..btn_d7.
 */
import { readName } from '../engine/mujoco';
import type { Sim } from '../engine/sim';
import type { BoardInputs, FirmwareBoard } from './board';
import { BOARD_KIND } from './protocol';

export const UNO_LED_PINS = [8, 9, 10, 11, 13] as const;
export const UNO_BUTTON_PINS = [4, 5, 6, 7] as const;
export type UnoButton = (typeof UNO_BUTTON_PINS)[number];

/** An LED and how bright it is now (its pin's duty over the last ms). */
export interface UnoLight { pin: number; geom: number; color: [number, number, number]; level: number }

export class UnoBreadboard implements FirmwareBoard {
  readonly kind = BOARD_KIND.uno;
  pins: Float32Array | null = null;
  private pressed = 0;
  private readonly leds: Array<{ pin: number; geom: number; color: [number, number, number] }>;
  readonly buttonGeoms: Map<UnoButton, number>;

  constructor(private readonly sim: Sim) {
    const m = sim.model;
    const geom = (name: string): number => {
      for (let i = 0; i < m.ngeom; i += 1) if (readName(m, m.name_geomadr[i]) === name) return i;
      throw new Error(`firmware.board uno: the scene has no geom "${name}" (use robots/uno/breadboard/scene.xml)`);
    };
    this.leds = UNO_LED_PINS.map((pin) => {
      const g = geom(`led_d${pin}`);
      const mat = m.geom_matid[g];
      const rgba = mat >= 0 ? m.mat_rgba : m.geom_rgba;
      const o = (mat >= 0 ? mat : g) * 4;
      return { pin, geom: g, color: [rgba[o], rgba[o + 1], rgba[o + 2]] as [number, number, number] };
    });
    this.buttonGeoms = new Map(UNO_BUTTON_PINS.map((pin) => [pin, geom(`btn_d${pin}`)]));
  }

  seed(): void {
    // Nothing random on a breadboard.
  }

  /** Hold a button down (true) or let go of it. */
  press(pin: UnoButton, down: boolean): void {
    this.pressed = down ? this.pressed | (1 << pin) : this.pressed & ~(1 << pin);
  }

  releaseAll(): void {
    this.pressed = 0;
  }

  /** The buttons held now (bit n = pin n). */
  get held(): number {
    return this.pressed;
  }

  /** Hold exactly these buttons (bit n = pin n, D4..D7 only): the automatic check presses them. */
  setHeld(mask: number): void {
    this.pressed = mask & UNO_BUTTON_PINS.reduce((m, p) => m | (1 << p), 0);
  }

  isPressed(pin: UnoButton): boolean {
    return ((this.pressed >> pin) & 1) === 1;
  }

  inputs(): BoardInputs {
    return { adc: new Array(11).fill(0), obstacleLeft: false, obstacleRight: false, sonar: -1, extDrive: this.pressed, extLevel: 0 };
  }

  /** Each LED's brightness: its pin's average level, 0 when no program runs. */
  lights(): UnoLight[] {
    return this.leds.map((l) => ({ ...l, level: this.pins ? Math.min(1, Math.max(0, this.pins[l.pin])) : 0 }));
  }

  /** For tests: which LEDs are lit (level > 0.5), as pin numbers. */
  litPins(): number[] {
    return this.lights().filter((l) => l.level > 0.5).map((l) => l.pin);
  }

  get simTime(): number {
    return this.sim.time;
  }
}
