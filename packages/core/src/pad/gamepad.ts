/**
 * A real gamepad through the browser's Gamepad API, polled each frame. Button and axis indices
 * are the "standard" mapping's. A pad without it numbers its buttons and other axes its own way
 * (a trigger resting at -1 can sit where the right stick should be), so only its left stick is read.
 */
import type { DuckButton, DuckInput } from './duck';

export interface GamepadLike {
  connected: boolean;
  mapping: string;
  axes: readonly number[];
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
}

/** Standard-mapping button index -> duck button. */
const BUTTONS: Array<[number, DuckButton]> = [
  [0, 'A'], [1, 'B'], [2, 'X'], [3, 'Y'], [4, 'LB'], [5, 'RB'], [6, 'LT'], [7, 'RT'],
  [8, 'select'], [9, 'start'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right'], [16, 'home'],
];

/** The pad's input, and whether it has the standard layout (else only its left stick counts). */
export type GamepadInput = DuckInput & { standard: boolean };

export function readGamepad(pads: ReadonlyArray<GamepadLike | null> | undefined): GamepadInput | null {
  const connected = (pads ?? []).filter((p): p is GamepadLike => Boolean(p?.connected));
  const pad = connected.find((p) => p.mapping === 'standard') ?? connected[0];
  if (!pad) return null;
  const a = (i: number) => pad.axes[i] ?? 0;
  const standard = pad.mapping === 'standard';
  const held = new Set<DuckButton>();
  if (standard) for (const [i, b] of BUTTONS) if (pad.buttons[i]?.pressed) held.add(b);
  // The API's y axes point down; the runtime's point up.
  const right = standard ? { x: a(2), y: -a(3) + 0 } : { x: 0, y: 0 };
  return { left: { x: a(0), y: -a(1) + 0 }, right, held, standard };
}
