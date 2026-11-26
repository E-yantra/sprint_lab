# Engine

## Overview

The MuJoCo layer: it loads the WASM module once, compiles an exercise's MJCF scene into a `Sim`, and
exposes a small, typed API over `MjModel`/`MjData` for everything else in the app (renderer, ROS bridge,
pads, brains, Python).

`Sim` is the single owner of the physics state. Nothing else steps the simulation; the frame loop in
`src/main.ts` calls `Sim.advance` or `Sim.advanceAsync` and then reads state back out.

| File | Role |
| --- | --- |
| `mujoco.ts` | Module loading, scene compilation, error cleaning, name reading |
| `sim.ts` | `Sim`: stepping, actuators, sensors, bodies, keyframes, control loops |

## Interface

### Module and scene (`mujoco.ts`)

- `MainModule`, `MjData`, `MjModel` — re-exported Emscripten types.
- `loadMujocoOnce(wasmBase?, wasmBinary?)` — loads the WASM module once and caches the promise.
- `withoutMemoryMessages(fn)` — runs `fn` with MuJoCo's allocation warnings suppressed.
- `SceneError` — thrown when a scene fails to compile.
- `cleanMujocoMessage(err)` — strips Emscripten noise from a MuJoCo error message.
- `compileScene(mj, files, scenePath)` — writes the exercise files into the Emscripten FS and compiles the MJCF.
- `readName(model, adr)` — reads a NUL-terminated name from the model's name buffer.

### Simulation (`sim.ts`)

- `MAX_FRAME_DT` (0.1 s) — the largest frame delta the sim will accept.
- `ActuatorInfo` — `name`, `joint`, `ctrlMin`, `ctrlMax`, `servo`.
- `SensorInfo` — `name`, `type`, `dim`.
- `ControlLoop` — `act(sim, dt)` contract implemented by brains.
- `Sim` — `static load`, `paused`, `disposed`, `time`, `stepCount`, `generation`, `controlled`,
  `setControlLoop`, `onControlError`, `floorZ`, `getJoints`, `getCtrl`, `getJointVelocities`,
  `getActuatorForces`, `isServo`, `getBodyPose`, `getBodyPosition`, `getSensors`, `setCtrl`, `setInitial`,
  `setKeyframe`, `keyframeCtrl`, `setLimp`, `setServoGain`, `reset`, `pause`, `resume`, `advance`,
  `advanceAsync`, `onStep`, `onBeforeStep`, `onUnstable`, `dispose`.
- `Sim` scene inventories (read-only, filled at load): `actuators`, `jointNames`, `freeBodies`, `bodyNames`,
  `sensors`, `cameras`, `keyframes`.

## Invariants

- `[sim.ts:Sim.setCtrl]` throws `RangeError` on a non-finite value; one NaN makes MuJoCo ignore every actuator
  for that step, so callers must validate first.
- `[sim.ts:Sim.advance]` throws when a control loop is set; a controlled sim must be stepped with
  `[sim.ts:Sim.advanceAsync]`, which awaits the loop's action.
- `[sim.ts:Sim.generation]` increments on every `reset` and `dispose`; async work started before a reset must
  compare the generation before writing back.
- `[sim.ts:Sim.disposed]` is terminal: every method is a no-op or throws after `dispose`.
- `[sim.ts:MAX_FRAME_DT]` caps the delta passed to `advance`/`advanceAsync`, so a backgrounded tab cannot
  integrate a huge step.
- `[mujoco.ts:loadMujocoOnce]` returns the same module instance for every call; the WASM heap is shared.
- `[mujoco.ts:compileScene]` writes files into the Emscripten FS rather than `MjVFS`, because the byte-by-byte
  VFS path is orders of magnitude slower for large mesh sets.
- `[mujoco.ts:readName]` is used instead of `mj_id2name`, which returns garbage for unnamed objects in
  `@mujoco/mujoco` 3.14.

## Side Effects

- `[mujoco.ts:loadMujocoOnce]` fetches and instantiates the WASM binary and allocates the MuJoCo heap.
- `[mujoco.ts:compileScene]` writes the exercise's files into the Emscripten virtual filesystem.
- `[sim.ts:Sim.load]` allocates `MjModel`/`MjData`; `[sim.ts:Sim.dispose]` frees them. The 512 MB HolA scenes
  need the heap in one piece, so overlays release their MuJoCo memory before a new scene compiles.
- `[sim.ts:Sim.onUnstable]` fires when MuJoCo resets itself after a divergence; the app pauses and shows a banner.
- `[sim.ts:Sim.onStep]` and `[sim.ts:Sim.onBeforeStep]` run user callbacks inside the step, so they must not
  re-enter `advance`.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
