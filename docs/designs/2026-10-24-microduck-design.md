# physical-ai-sim-lab — Microduck: a walking biped driven by its own trained policies

Date: 2026-10-24
Status: draft, awaiting review
Builds on:
- the [Part 1 spec](2026-10-13-part1-browser-sim-design.md): the simulator, exercise files and pads this extends;
- the throwaway onnxruntime-web check of 2026-10-24 (results under [Decisions](#decisions)).

## Purpose

Microduck is Pollen Robotics' 25 cm, 800 g biped. Its walking, standing and skills are neural policies, trained with reinforcement learning in [microduck_rl](https://github.com/pollen-robotics/microduck_rl) and run on the robot at 50 Hz by its Rust runtime ([microduck](https://github.com/pollen-robotics/microduck)).

This spec adds the duck to the playground as the robot really is: the exact model, its published policies, and the gamepad mapping of its runtime. A student drives it with a real gamepad, the keyboard or the on-screen pad, and the duck walks, sits, stands and picks from the ground because its own trained networks are running, not scripted motions.

It also adds the first piece of a longer-term goal: running trained policies, for any robot on the platform, in the browser. The policy runtime and the stepper that waits for policy actions are general; only the duck's observation and skill logic are duck-specific.

## Success criteria

1. The exercise opens the duck from microduck_rl's `main` branch with no change to Pollen's files, standing in the STAND keyframe.
2. Pressing Start once turns the policy on. The duck then stands still at zero command and stays upright (tested over 10 s).
3. With the policy on, holding forward walks the duck forward, sideways strafes it, and turning turns it, within the runtime's limits (vx ±0.4 m/s, vy ±0.3 m/s, yaw ±1.0 rad/s).
4. A sits the duck down and A again stands it up; B runs one ground pick and returns to walking.
5. A real gamepad works with the runtime's mapping: D-pad modes, both sticks, A, B, Start and Select (table below). Keyboard and on-screen pad reach the same controls.
6. Policy actions are computed from the state at each control step, in simulation time. Two runs with the same inputs give the same trajectory, on any machine.
7. A wrong policy file (wrong input or output size, joint names that don't match the scene) is refused when the exercise opens, with an error pointing at its front-matter line.
8. The head camera shows in the corner inset.
9. All existing tests stay green; the new tests below pass in `npm test` and `npx playwright test`.

## Decisions

| Decision | Choice | Why |
|---|---|---|
| Model source | microduck_rl **`main`**, pinned at `1e79c29` (2026-08-25); the whole folder `src/mjlab_microduck/robot/microduck/` copied as is | The user's choice. `main`'s `robot_allcollisions.xml` is the model `develop` renamed `robot_groundcontact.xml` (same joints, keyframes and collisions; only float noise differs), and it is the file Pollen's own browser simulator uses. |
| Scene used | Pollen's `scene.xml` (includes `robot_allcollisions.xml`, floor, light, keyframes INIT, STAND, SIT, FOLD) | Its STAND keyframe is the policies' home pose at z = 0.12, exactly. |
| Timestep | 0.005 s, set by our wrapper scene | No duck XML sets one (MuJoCo's default is 0.002); training, `infer_policy.py` and Pollen's Space all use 0.005. |
| Actuators | The XML position servos, unchanged (`chosen_actuator`: kp 0.55, forcerange ±0.96) | Training used a servo model (BAM, firmware kp 200) instead, but Pollen's own browser simulator ([pollen-robotics/microduck-simulator](https://huggingface.co/spaces/pollen-robotics/microduck-simulator), commit `ad9d41a`) runs the same policies on these XML servos and they walk. The first closed-loop test confirms it here. |
| Policies | The published set from Hugging Face [`pollen-robotics/microduck-policies`](https://huggingface.co/pollen-robotics/microduck-policies), revision `665ae4e` (Apache-2.0), vendored as is | The set the real duck ships with. `velstand.onnx` is the runtime's walk policy: it also stands still at zero command and gets up after a fall, so no separate stand policy is needed. |
| Policy runtime | **onnxruntime-web 1.30.0**, CPU wasm build, one thread, loaded only by exercises that run a policy | Runs any ONNX policy (recurrent ones and other robots' later), not only small networks. Measured on `alpha_walking.onnx`: 0.04 ms per inference (99th percentile 0.24 ms), bit-identical results over 1000 runs and between Chrome and Node, and awaiting `run()` does not yield to the event loop, so many control steps fit in a frame. 3.7 MB gzipped, plus about 190 ms setup the first time. |
| Skill logic | A port of the runtime's controller, `robotd/src/control.rs` in microduck at `942e58e` (release 0.17.8) | It is pure computation (sensors and command in, joint targets out) and is the authority for priorities, timings and command encodings. |
| Gamepad | The runtime's current mapping (`docs/robot/cheatsheet.md`, `pad-map/src/mapper.rs`, `robotd-params/src/pad_axes.rs` at `942e58e`) | The user's choice. Pollen's Space uses an older mapping; students who later hold the real duck's pad find the same controls. |
| Tuning | Training's values: action scale 1.0, no action low-pass | The simulation reproduces training's conditions. The runtime's choices for the real robot (scale 0.9 walking with battery-voltage compensation, low-pass 0.5 head and 0.7 legs, standing gain 0.8×) are kept beside them in one tuning object, so trying them is a one-line change. |
| Exercise name | Theme `microduck`, exercise `01-microduck`, titled "Microduck" | The user's choice. |
| Display rate | 60 fps assumed | The user's experience of current laptops and tablets. Not required by the design: control steps are not tied to frames. |

## Licenses

| Files | License | What we owe |
|---|---|---|
| Duck XML, configs, `.part` metadata (microduck_rl) | Apache-2.0 | Keep the notice; say what we changed (nothing). |
| Duck STL meshes (microduck_rl) | **CC BY-NC-SA 4.0** (stated in `develop`'s `LICENSE-MODELS.md`; `main`'s README says "Hardware design files are licensed under Creative Commons BY-SA-NC") | Credit Pollen Robotics, link the repo and license. **Non-commercial only**: commercial use of the simulator would need Pollen's permission or other meshes. |
| Policies (Hugging Face) | Apache-2.0 | Keep the notice. |
| Controller port (microduck runtime) | Apache-2.0 | Header in each ported file naming the source file and commit. |
| onnxruntime-web | MIT | Notice in the vendored folder. |

`public/robots/microduck/PROVENANCE.md` and `public/robots/microduck-policies/PROVENANCE.md` record sources, commits, licenses and these notes. The exercise page links both repositories and both licenses.

## Architecture

```
exercise.md ──► loader ──► VFS (scene, robot XML, meshes, policy files)
                    │
                    ▼
               Session: Sim (MuJoCo, timestep 0.005, STAND keyframe)
                    │
    frame loop ─────┤ sim.advance(dt) ── steps physics; at each control step:
                    │        └─► ControlLoop.act()  (awaited, sim time stands still)
                    │                └─► DuckBrain: observation ─► Policy.run() ─► targets ─► ctrl
                    │
 gamepad / keys / on-screen pad ─► DuckPad (runtime mapping) ─► DuckBrain commands
```

### 1. Vendored files

- `public/robots/microduck/`: Pollen's folder from `main` at `1e79c29`, unchanged (6 robot variants, 6 scenes, configs, `add_backlash.py`, 47 STLs and 47 `.part` files in `assets/`). We add only `PROVENANCE.md`, `LICENSE` (Apache-2.0 text) and `.indexignore` (below).
- `public/robots/microduck-policies/`: all ten `.onnx` files and `manifest.json` from the Hugging Face revision, unchanged, plus `PROVENANCE.md`. About 8 MB in git; an exercise downloads only the policies it maps.
- Meshes are committed raw, like the SO-101's; `npm run index` writes the gzipped copies the app downloads.

### 2. Listing ignore (`scripts/build-index.mjs`)

A folder mapping such as `assets/` downloads every file its `files.json` lists. The duck's `assets/` folder also holds 47 `.part` files and 9 meshes `robot_allcollisions.xml` does not use. A new optional `.indexignore` file in any folder under `public/robots/` lists file-name globs (one per line, `#` comments) that build-index leaves out of that folder's `files.json`. The files stay in the repo and on the server; the app just doesn't fetch them. The duck's lists `*.part` and the unused meshes by name. This is also the fix issue #19 asks for on the SO-101's unused meshes (not applied there in this work).

### 3. Exercise files and the wrapper scene

The exercise folder holds `exercise.md` and a two-line wrapper `scene.xml`:

```xml
<mujoco model="microduck">
  <option timestep="0.005"/>
  <include file="microduck_scene.xml"/>
</mujoco>
```

Front matter of `public/exercises/microduck/01-microduck/exercise.md`:

```yaml
title: Microduck
scene: scene.xml
files:
  scene.xml: scene.xml
  microduck_scene.xml: ../../../robots/microduck/scene.xml
  robot_allcollisions.xml: ../../../robots/microduck/robot_allcollisions.xml
  assets/: ../../../robots/microduck/assets/
  policies/velstand.onnx: ../../../robots/microduck-policies/velstand.onnx
  policies/alpha_sitstand.onnx: ../../../robots/microduck-policies/alpha_sitstand.onnx
  policies/alpha_ground_pick.onnx: ../../../robots/microduck-policies/alpha_ground_pick.onnx
keyframe: STAND
controls:
  pad: duck
brain:
  type: microduck
  policies:
    walk: policies/velstand.onnx
    sitstand: policies/alpha_sitstand.onnx
    ground_pick: policies/alpha_ground_pick.onnx
camera:
  follow: trunk_base
  inset: head_camera
```

`theme.yaml` titles the theme "Microduck".

### 4. Keyframes (`src/exercise/manifest.ts`, `src/engine/sim.ts`)

New top-level key **`keyframe:`**, the name of a `<key>` in the scene. On every reset the sim applies it with `mj_resetDataKeyframe` (qpos including the free base, ctrl), then applies `initial:` on top, so both can be used together. Validation: the name must exist in the compiled model (error lists the scene's keyframes, pointing at the line). Today `initial:` can only set hinge and slide joints, which leaves a floating base at its default height while the legs bend; keyframes fix that for any floating-base robot.

### 5. Waiting for the controller (`src/engine/sim.ts`, `src/main.ts`)

A **control loop** is attached to the sim with a period in physics steps (`setControlLoop({ period, act })`; the duck's period is 4, i.e. 50 Hz). Its `act()` may return a promise.

Contract:
- Control steps fall on physics step counts that are multiples of the period, counted from the last reset; the first is before the first physics step.
- At a control step the sim calls `act()` and does not step physics until it settles. The action is computed from the state at exactly that step and applied before the next physics step.
- `advance(wallDt)` keeps its wall-clock budget: when the budget runs out, the backlog is dropped, as today, so a slow machine runs the simulation slower, never differently.
- Reset, pause, dispose or a new exercise while an `act()` is pending: its result is discarded (a generation counter). A rejected `act()` stops the loop, pauses the sim and reports the error in the errors panel.
- Without a control loop, stepping is exactly as today (existing listeners, ROS controllers and Python are untouched).

Because awaiting a settled onnxruntime call does not yield to the event loop, a frame can run as many control steps as its budget allows. The frame loop guards against re-entry while a frame's stepping is still awaiting.

The same mechanism is meant for a later "write the brain in Python" exercise (the sim waiting for Python's action each control step); that exercise is out of scope here.

### 6. Policy runtime (`src/policy/`)

- `onnx.ts`: loads onnxruntime-web on first use from `public/vendor/onnxruntime/` (copied there by a new `scripts/sync-onnxruntime.mjs` on install, like Pyodide; cached by the offline service worker). One thread, `wasm` execution provider. Works on pages that aren't cross-origin isolated.
- `policy.ts`, `Policy.load(bytes, expect)`: creates the session and checks it before it can drive anything:
  - exactly one input and one output, float32, shapes `[1, obs]` and `[1, act]` matching what the brain expects (duck: 61 and 14);
  - the metadata the export embeds, when present: `joint_names` must equal the scene's actuator order, and `default_joint_pos` must match the keyframe's ctrl within 1e-4;
  - a smoke run like Pollen's publish check: a zeros input and two seeded noisy inputs must give finite actions that are not all equal.

  `run(obs)` returns the action. A non-finite action is refused: the brain keeps its previous targets, turns the policy off (home) and reports it once, consistent with the simulator's NaN rule.
- Errors name the policy's front-matter line (`brain.policies.walk`).

### 7. The duck brain (`src/brains/microduck/`)

- `observation.ts`: the 61-number input, in the order embedded in the policy (`base_ang_vel, projected_gravity, joint_pos, joint_vel, actions, command, head_command, body_command`), built as `infer_policy.py --new-cmd-obs` builds it and checked against the runtime's `duck-control/src/obs.rs`:
  - gyro from the `imu_ang_vel` sensor (rad/s, trunk frame);
  - gravity: world (0, 0, −1) in the trunk frame, from the trunk orientation;
  - joint positions minus the home pose, and joint velocities, in actuator order;
  - the previous raw action;
  - twist (vx, vy, yaw), head (neck_pitch, head_pitch, head_yaw, head_roll), body (x, y, z, roll, pitch, yaw; x, y and yaw are always 0).

  No noise and no delays, as in `infer_policy.py`.
- `controller.ts`: the port of `control.rs`'s `Controller`, per control step:
  1. advance skill windows (ground-pick phase, the sit↔stand settle and rise);
  2. re-encode the command for the active skill;
  3. pick the network by priority: ground pick > sit/rise > stand-by-magnitude > walk. The stand slot (used when the command is below 0.05, as in the runtime) is only filled if an exercise maps a `stand` policy; with `velstand.onnx` walk handles standing. Roulade and kicks are not ported (out of scope);
  4. run it;
  5. targets = home + scale × action.

  Encodings and timings as the runtime has them:
  - **Sit/stand**: posture flag in twist.vx (1 = sit, 0 = stand). Sitting settles for 2.0 s (`sitstand_ramp_s`); standing up runs the sitstand network for 1.0 s (`sitstand_rise_s`), then walk takes over. While sitting, only standing up is accepted.
  - **Ground pick**: (cos 2πφ, sin 2πφ, 0) in the twist slots, φ advancing at 1/4.0 s, ending at φ = 0.7; head and body slots zeroed.
  - One move at a time; requests during another move are refused with the runtime's reason.
  - The action history carries across network switches, as on the robot.
- `power.ts`: the Start and Select states of the runtime: **limp** (torque off: the 14 servos' gains set to zero and restored later), **home** (servos hold the home pose; a 2 s ramp from wherever the joints are), **policy** (the brain drives).
  - Start tap: limp → home; home → policy; then each tap toggles policy ↔ home.
  - Start held 1.5 s: home.
  - Select released after 2–4 s: rest (sit through the sitstand policy if it is running, then limp). Held 4 s: shutdown, which in the simulator is the same as rest.
  - **Deviation**: the exercise opens in **home**, as if Start had already been pressed once, because the duck starts on its feet in the STAND keyframe. The real duck powers up limp.
- Command smoothing as the runtime does it: each control step, `cmd += 0.2 × (target − cmd)` for twist and head.

### 8. Gamepad, keyboard and on-screen pad

- `src/pad/gamepad.ts`: polls `navigator.getGamepads()` each frame, prefers a pad with the standard mapping, deadzone 0.1, stick up and right positive. Holds are timed in wall-clock time (they are human input). If a connected pad disappears for 1 s while the policy runs, the duck sits, as the runtime does.
- `src/pad/duck.ts`: one input state (two sticks, D-pad, A, B, X, Y, LB, RB, Start, Select, triggers) merged from gamepad, keyboard and on-screen pad, turned into brain commands with the runtime's mapping:

| Control | Mode | Effect |
|---|---|---|
| D-pad ← | (default) **move** | left stick y → vx, left stick x → −vy, right stick x → −yaw; positive deflection × max, negative × \|min\| (vx ±0.4, vy ±0.3, yaw ±1.0) |
| D-pad ↑ | **head** | walking command zero; right y → neck_pitch, −left y → head_pitch, −left x → head_yaw, right x → head_roll, each × 2.5 rad (the policy limits the real travel) |
| D-pad → | **head + move** | left y → vx, −left x → yaw, no strafe; −right y → head_pitch, −right x → head_yaw |
| D-pad ↓ | **body + head** | no walking; left y → body z (−0.025 to +0.010 m), left x → body roll × 0.2618; −right y → head_pitch, −right x → head_yaw |
| A | | sit ↔ stand |
| B | | ground pick |
| X, Y, LB, RB | | unbound, as on the real duck by default; shown as free |
| RT / LT | | the mouth and sounds on the real duck; this model has no mouth servo, so shown as inert with that note |
| Home | | the flashlight on the real duck; inert |
| Start / Select | | power states (section 7) |

  Keyboard: W/S/A/D left stick, arrow keys right stick, I/J/K/L D-pad (↑ ← ↓ →), R for A, G for B, Enter for Start, Backspace for Select (held). A held key is full deflection. Keys typed into the editor or terminal are left alone, as today.
- `src/ui/duck-pad-panel.ts`: the on-screen pad: two drag sticks (the existing stick widget), the D-pad with the current mode lit, A, B, Start, Select, and greyed X/Y/LB/RB/triggers with their notes. A status line shows the power state, the network driving (walk, sit, rise, ground pick) and any refused request's reason. While a program drives the robot the panel is disabled, as other pads are.
- `PadSettings.kind` gains `duck`; `controls.pad: duck` requires a `brain:` of type `microduck` (validation error otherwise).

### 9. Exercise 1, "Microduck"

The exercise files are wired as in section 3. The text, which the user owns and will rewrite, starts as:
- what the duck is (14 servos, no arms, a head camera, an IMU) and where its brain came from (trained in simulation with reinforcement learning, published as ONNX files);
- the controls table;
- things to try: press Start and drive; switch to head mode and look around through the head camera inset; sit and stand; a ground pick; turn the policy off with Start while walking and watch the duck lose its balance (a floating base is held up only by its control);
- links to both repositories, both licenses and the Hugging Face policies.

## What participants see

- Opening the exercise: the duck standing on a checker floor, the camera following it, the head camera in the corner, the duck pad under the view saying "Home: press Start to run the policy".
- After Start: the duck balancing in place, small corrections visible; the status line reads "Policy: walk".
- Errors: a broken policy file shows as an exercise error at its line; a policy that produces a non-finite action stops driving, and the errors panel says which policy and when.

## Error handling

| Situation | Behaviour |
|---|---|
| `keyframe:` names no key in the scene | Exercise error at the line, listing the scene's keyframes |
| Policy file missing or not ONNX | Exercise error at `brain.policies.<slot>` |
| Policy sizes or metadata don't match | Exercise error naming the mismatch (expected vs found) |
| Smoke run fails (non-finite or constant actions) | Exercise error: "this policy gives non-finite (or constant) actions on test inputs" |
| onnxruntime-web fails to load (offline before first visit) | Error panel: the policy runtime could not load; the sim still opens in home |
| Non-finite action at run time | Previous targets kept; reported once; policy turned off (home) |
| `act()` rejects | Control loop stops, sim pauses, error reported |
| Request refused by the controller (e.g. ground pick while sitting) | The pad's status line shows the runtime's reason |
| `controls.pad: duck` without a microduck brain | Exercise error at `controls.pad` |

## Testing

Vitest (Node, the same onnxruntime-web package):

- **Closed loop, first and decisive** (real model, real `velstand.onnx`, policy on from STAND):
  - zero command for 10 s: trunk height stays above 0.08 m and gravity z below −0.9;
  - forward at 0.3 m/s for 10 s: the trunk advances more than 1.0 m and stays upright;
  - A: trunk height drops to within 2 cm of the SIT keyframe's 0.07 m; A again: upright and walking within 4 s;
  - B: the ground pick completes (φ reaches 0.7) and walking resumes upright.

  If `velstand.onnx` fails on the XML servos, the fallback is the pair Pollen's Space runs (`alpha_walking.onnx` for walk, `alpha_stand.onnx` for the runtime's stand slot); that decision is recorded in the plan's ledger.
- Determinism: two runs of 5 s with the same command produce identical qpos.
- Policy runtime: a fixed input gives the recorded action exactly; each validation rule refuses a bad file (wrong shape, wrong joint names, NaN-producing test model) with its message.
- Control loop: `act()` is called exactly at multiples of the period; physics never passes a control step without the action; reset or exercise switch during a pending `act()` discards it; a rejection pauses the sim.
- Observation: at the STAND keyframe the joint block is 0 within 1e-6 and gravity is (0, 0, −1) within 1e-6; a known tilt gives the expected gravity vector.
- Controller: ports of `control.rs`'s own tests that apply (priorities, sit settle and rise timing, ground-pick phase, refusals), plus encodings per skill.
- Power states: Start/Select taps and holds give the transitions above; limp zeroes and home restores the servo gains.
- Pad mapping: each row of the table, including signs and asymmetric limits; keyboard and on-screen input reach the same state.
- Manifest: `keyframe:` and `brain:` parsing and every validation error; `controls.pad: duck` without a brain.
- Build index: `.indexignore` globs leave files out of `files.json`; folders without one are unchanged.

Playwright:
- the exercise opens with no console errors; the duck pad and head-camera inset are visible;
- Start, then holding W for 3 s of simulation time moves the trunk forward;
- the on-screen A button sits the duck.

Before any PR: `npm test && npx playwright test` locally (CI runs no tests).

## Out of scope

- The policy visualizer (inputs, actions, activations, Netron view): set aside by the user for later.
- A Python "be the brain" exercise using the control loop.
- Kicks, roulade and the roller variant; binding X/Y/LB/RB to skills.
- Pollen's servo model (BAM), unless the closed-loop test shows the XML servos can't carry the policies.
- Sensor noise and delays, battery voltage, the mouth servo, sounds.
- Training policies in the browser (onnxruntime-web 1.30 ships inference only).
- ROS 2 or MQTT interfaces for the duck.
- Applying `.indexignore` to the SO-101 folder (issue #19).
