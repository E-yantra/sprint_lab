# Pad

## Overview

Manual control for the exercise's robots: keyboard keys, an on-screen joystick, and a real gamepad all feed
one input model. `Pad` owns the per-kind control law (differential drive, omni, Ackermann car, quadrotor),
`DuckPad` owns the Microduck's D-pad/button state machine, and `kinematics.ts` holds the pure mixing maths.

| File | Role |
| --- | --- |
| `pad.ts` | `Pad`: robot discovery, selection, per-frame update, readout |
| `car.ts` | Ackermann steering for car-like robots |
| `duck.ts` | `DuckPad`: D-pad modes, button holds, requests to the brain |
| `gamepad.ts` | Reads a `Gamepad` into the shared input shape |
| `keys.ts` | Key tables, `HeldKeys`, keyboard-to-input mapping |
| `kinematics.ts` | Wheel/thruster mixing, attitude stabilisation |

## Interface

### Pad (`pad.ts`)

- `PadKind` (`'drive' | 'omni' | 'quad' | 'car' | 'joints' | 'duck'`), `PadInput`.
- `frameOf`, `toLocal`, `freeRoots`, `bodyName` — scene helpers.
- `Pad` — `static create`, `robots`, `selected`, `driven`, `select`, `update`, `setEnabled`, `reset`,
  `dispose`, `readout`.

### Car (`car.ts`)

- `CarRobot`, `ackermann`, `maxCarSteer`, `findCars`.

### Duck (`duck.ts`)

- `DuckButton`, `Stick`, `DuckInput`, `DuckMode`, `NO_INPUT`, `mergeInputs`.
- `DuckPad` — `mode`, `update`, `reset`.

### Gamepad (`gamepad.ts`)

- `GamepadLike`, `GamepadInput`, `readGamepad(pads)`.

### Keys (`keys.ts`)

- `JOINT_KEYS`, `DUCK_KEYS`, `PAD_KEYS` — key tables per pad kind.
- `isTyping(target)` — true when focus is in a text field, so keys are not stolen.
- `HeldKeys` — `attach`, `has`, `press`, `release`, `setEnabled`, `dispose`.
- `padInput(kind, held, stick)`, `duckKeyInput(held, left, right)`.

### Kinematics (`kinematics.ts`)

- `Wheel`, `Intent`, `TURN_SHARE` (0.3), `wheelSpeeds`.
- `Thruster`, `Wrench`, `mixer`.
- `AttitudeState`, `QuadTarget`, `brake`, `stabilise`.

## Invariants

- `[pad.ts:Pad.create]` returns a `string` (an error message) instead of a `Pad` when the scene has no robot of
  the requested kind; callers must check the type.
- `[pad.ts:Pad.update]` is the only writer of actuator targets for a pad-driven robot; it clamps to the
  actuator's control range.
- `[duck.ts:DuckPad.update]` resolves the D-pad mode in the order up → head, right → head_drive, left → drive,
  down → body_pose, so the last matching direction wins.
- `[duck.ts:DEADZONE]` suppresses stick noise below 0.1 before it reaches the brain.
- `[duck.ts:HOME_HOLD_S]`, `[duck.ts:REST_S]`, `[duck.ts:SHUTDOWN_S]` and `[duck.ts:PAD_LOSS_S]` are the hold
  durations that turn a button press into a power request.
- `[gamepad.ts:readGamepad]` reads only the left stick for pads without a standard mapping.
- `[keys.ts:isTyping]` must gate key handling, or typing in the editor would drive the robot.
- `[kinematics.ts:stabilise]` is a pure function of the attitude state and target; it holds no state itself.

## Side Effects

- `[keys.ts:HeldKeys.attach]` adds `keydown`/`keyup` listeners to a window; `dispose` removes them. The 3D
  view's pop-out window gets its own attachment.
- `[pad.ts:Pad.update]` writes actuator targets into the `Sim` through `Sim.setCtrl`.
- `[duck.ts:DuckPad.update]` returns requests (`PowerEvent`, `'sit'`, `'ground_pick'`, `'pad_lost'`) that
  `src/main.ts` forwards to `MicroduckBrain.request`.
- `[pad.ts:Pad.dispose]` and `[duck.ts:DuckPad.reset]` clear per-run state so a new exercise starts clean.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
