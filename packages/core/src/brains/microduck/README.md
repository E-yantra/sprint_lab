# Microduck Brain

## Overview

The Microduck brain turns a learned locomotion policy into MuJoCo actuator targets. It is the only
`ControlLoop` in the repository that drives a whole robot from ONNX policies rather than from
hand-written kinematics.

The package is split into four layers:

| Layer | File | Role |
| --- | --- | --- |
| Contract | `constants.ts` | Joint order, observation/action widths, control period, sensor names |
| State machine | `power.ts` | Power modes (`limp`, `home`, `policy`, `resting`) and the events that move between them |
| Observation | `observation.ts` | Builds the 61-wide observation vector from `Sim` sensors and the pad command |
| Policy plumbing | `policies.ts` | Loads and validates the exercise's ONNX policies against the compiled scene |
| Control | `controller.ts` | Selects a net per skill, applies tuning/low-pass filters, produces 14 joint targets |
| Loop | `brain.ts` | `MicroduckBrain` implements `ControlLoop`, owns the power state machine and the pad target |

## Interface

### Constants (`constants.ts`)

- `JOINTS` — the 14 servo joint names, in policy order.
- `OBS_LEN` (61), `ACTION_LEN` (14), `OBSERVATION_NAMES` — the observation layout the policies expect.
- `HEAD_JOINTS` (`[5, 6, 7, 8]`) — indices of the head joints inside `JOINTS`.
- `CONTROL_DT` (0.02 s) — the policy period.
- `TRUNK` (`'trunk_base'`), `GYRO` (`'imu_ang_vel'`) — body and sensor names read from the scene.
- `STANDING_THRESHOLD` (0.05) — trunk height above which the robot counts as standing.

### Power (`power.ts`)

- `PowerMode`, `PowerEvent`, `PowerChange`, `RAMP_S` (2 s).
- `powerEvent(mode, event, canSit)` — pure transition function returning the next mode plus the ramp/sit flags.

### Observation (`observation.ts`)

- `Sensors`, `BodyPose`, `Command`, `ZERO_COMMAND`.
- `gravityInBody(q)` — rotates world gravity into the trunk frame.
- `readSensors(sim)` — reads gyro, gravity, joint positions and velocities from a `Sim`.
- `buildObservation(s, home, lastAction, c)` — assembles the `Float32Array` of length `OBS_LEN`.

### Policies (`policies.ts`)

- `LoadedBrain` — the loaded nets plus the scene's home pose and keyframe.
- `loadBrainPolicies(ort, exercise)` — loads `brain.walk`/`stand`/`sitstand`/`ground_pick` from the exercise files.

### Controller (`controller.ts`)

- `Net`, `Nets`, `Tuning`, `TRAINING`, `ROBOT`, `Skills`, `SKILLS`, `Label`, `Step`.
- `Controller` — `busy`, `sitting`, `driving`, `lastAction`, `hasNet`, `reset`, `stopMoves`, `forget`,
  `beginShutdownSit`, `startGroundPick`, `sitToggle`, `step`.

### Loop (`brain.ts`)

- `BrainPolicies`, `DuckTarget`, `DuckRequest`, `BrainStatus`.
- `MicroduckBrain implements ControlLoop` — `status`, `setTarget`, `request`, `reset`, `act`.

## Invariants

- `[constants.ts:JOINTS]` fixes the joint order; every observation and action index is derived from it, so
  reordering the array silently corrupts the policy input.
- `[constants.ts:OBS_LEN]` and `[constants.ts:ACTION_LEN]` must match the ONNX model widths; `[policies.ts:loadBrainPolicies]`
  rejects a model whose input/output width differs.
- `[brain.ts:MicroduckBrain]` throws when `sim.model.opt.timestep` does not divide `CONTROL_DT`, because the
  policy must be stepped on an exact multiple of the physics timestep.
- `[controller.ts:Controller.step]` throws on a non-finite action value; a single NaN would make MuJoCo ignore
  every actuator for that step.
- `[policies.ts:loadBrainPolicies]` loads each slot with `Policy.load` pinned to `OBS_LEN`/`ACTION_LEN` and
  `OBSERVATION_NAMES`, so a model with different widths or observation names is rejected as an `ExerciseError`.
- `[policies.ts:LoadedBrain.check]` compares each policy's joint names with the scene's servos and its
  `defaultJointPos` with the keyframe's home pose (`HOME_TOLERANCE`), and returns the mismatches as
  `ExerciseError`s; `src/session.ts` runs it before the exercise is activated.
- `[power.ts:powerEvent]` is pure: the same `(mode, event, canSit)` always yields the same `PowerChange`.
- `[brain.ts:MicroduckBrain.act]` returns exactly `ACTION_LEN` targets in `JOINTS` order.

## Side Effects

- `[policies.ts:loadBrainPolicies]` fetches and parses ONNX bytes through the `Ort` runtime and allocates
  inference sessions that must be released with `LoadedBrain.release`.
- `[brain.ts:MicroduckBrain]` registers itself as the sim's control loop via `Sim.setControlLoop`, which makes
  `Sim.advance` throw and forces the frame loop onto `Sim.advanceAsync`.
- `[controller.ts:Controller]` keeps mutable per-run state (last action, filters, skill phase) that
  `reset`/`forget` clear.
- `[observation.ts:readSensors]` reads `Sim` state only; it never writes to the simulation.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
