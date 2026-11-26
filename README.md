# e-Yugma Playground

<img src="packages/core/public/brand/e-yugma-logo.png" alt="e-Yugma" width="180" />

**e-Yugma** (e-Yantra): **Y**outh-centric **U**pskilling through **G**uided
**M**entorship and **A**utomation. *Yugma* means union: guru and shishya,
theory and practice, simulation and physical systems, mentorship and
automation, academia and industry.

MuJoCo in the browser for e-Yantra's physical AI themes (LeRobot SO-101,
Hola the Explorer, Khoj-o-Drone, PacBot, Microduck, Spark). Physics runs in WebAssembly on
each participant's laptop; rendering uses WebGL. Nothing to install: open the
page.

- Engine: official [`@mujoco/mujoco`](https://www.npmjs.com/package/@mujoco/mujoco) 3.14.0 (pinned)
- Robot: [MuJoCo Menagerie `robotstudio_so101`](https://github.com/google-deepmind/mujoco_menagerie/tree/main/robotstudio_so101), see `playground/robots/so101/PROVENANCE.md`
- Robot: Pollen Robotics' [Microduck](https://github.com/pollen-robotics/microduck_rl) with its published policies, see `playground/robots/microduck/PROVENANCE.md` (meshes CC BY-NC-SA 4.0: non-commercial)
- Policies: [onnxruntime-web](https://www.npmjs.com/package/onnxruntime-web) 1.30.0 (pinned), loaded only by exercises with a `brain`
- Robot: Waveshare's **Spark** (Arduino UNO), programmed in **embedded C**: compiled in the browser by [binji/wasm-clang](https://github.com/binji/wasm-clang) (clang 8 + lld, pinned by checksum) and run on an emulated ATmega328P in lock-step with the physics, see `playground/robots/spark/PROVENANCE.md` and `packages/core/firmware/spark/README.md`
- Renderer: three.js, with MuJoCo's own visual overlays (frames, contacts, forces, inertia, joint axes, collision shapes, labels, ...) under **Overlays** on the 3D view, off until ticked

## System Overview

One Vite/TypeScript page with no server component. `src/main.ts` is the
composition root: it loads the MuJoCo WASM module, builds the in-page ROS 2
graph, constructs every UI component, attaches the exercise's controllers and
brain, and runs the frame loop that steps the sim and redraws.

```mermaid
graph TD
  engine[src/engine: MuJoCo WASM + Sim] --> render[src/render: three.js viewer, geoms, overlays]
  engine --> ros[src/ros: graph, messages, actions, controllers]
  engine --> pad[src/pad: manual control laws]
  engine --> brains[src/brains: ONNX policy control loops]
  policy[src/policy: onnxruntime-web] --> brains
  exercise[src/exercise: manifest, loader, markdown] --> main[src/main.ts: boot + frame loop]
  ros --> python[src/python: Pyodide worker bridge]
  mqtt[src/mqtt: broker + mosquitto CLI] --> python
  ros --> ui[src/ui: workbench]
  python --> ui
  render --> ui
  ui --> main
  session[src/session.ts: active exercise] --> main
  offline[src/offline.ts: service worker cache] --> main
  pyassets[python/: rclpy, paho, simlab] --> python
  assets[playground/: exercises, robots; core public/vendor] --> exercise
  assets --> engine
```

Physics runs in WebAssembly on the participant's laptop; rendering uses WebGL.
Python runs in a Web Worker under Pyodide, and its `rclpy` and `paho-mqtt`
calls cross back to the page through a shared-memory inbox, so a program can
publish, subscribe, call services and drive the robot without blocking the
render loop. The ROS 2 graph and the MQTT broker both live in the page, so no
network broker or DDS is needed.

## Run

One repo, two npm packages (workspaces):

- `packages/core/` (`@simlab/core`): the app: engine, renderer, workbench, Python and the ROS 2 graph.
  Its `simlab` command builds and serves the app with a content folder laid out at the site root.
- `playground/` (`@simlab/playground`): the exercises, robot models and guides, and their tests.

```bash
npm install            # both packages; copies mujoco.wasm and Pyodide into packages/core/public/vendor/, and downloads the C compiler (~60 MB)
npm run dev            # http://localhost:5173 (core, serving the playground's content)
npm run build          # static site in dist/ (same layout as before the split)
npm run test:affected  # only the suites your changes touch (see below)
npm test               # both suites: test:core, then test:playground
npm run test:e2e       # browser tests (needs Google Chrome installed)
```

Each package has its own tests:

- `npm run test:core`: the app's tests, on core's own fixture exercises
  (`packages/core/tests/fixtures/content/`) and the robot models in `playground/robots/`.
- `npm run test:playground`: every exercise compiles and steps, the Python starters, the
  exercise commands, the robot models, Forest Airport, the ROS contract.
- `npm run test:affected`: core (or a robot model) changed: the core suite and the playground's
  quick check (every exercise compiles and steps); other playground files changed: the playground
  suite; root files changed: both. Run the full suites before merging to `master`.

## Hosting for a workshop

- **Main: GitHub Pages.** Pushing to the default branch (`master` or `main`) builds and deploys `dist/`
  (`.github/workflows/pages.yml`; enable Pages with source "GitHub Actions" in the repo settings).
  It runs no tests, to save Actions minutes: run `npm test && npx playwright test` locally before a PR. A CDN
  handles 100+ participants loading ~9 MB each at once.
- **Backup on the venue LAN:** `npm run serve:lan` serves on port 8080 of this
  laptop. Participants open `http://<laptop-ip>:8080/`. One laptop on venue
  Wi-Fi may struggle with many simultaneous first loads; stagger them.

Open a specific exercise with `?exercise=<theme>/<folder>`, e.g.
`?exercise=lerobot-so101/02-helping-hand`. Picking an exercise in the Explorer (left)
happens in place (no page reload); Back/Forward move between exercises.

**Offline cache.** After the first visit, a service worker keeps every file the
app needs on the laptop (engine, meshes, all listed exercises), so the
simulator keeps working if the venue Wi-Fi drops or crawls. Pages are still
fetched online first (with a 3 s fallback to the cached copy), so new deploys
arrive when there is a connection. Each deploy gets its own cache, which means
the first online visit after a deploy downloads everything once (~10 MB):
**deploy the day before the workshop, not during it**, and ask participants to
open the page once beforehand. The cache is off in `npm run dev`.

## Arduino exercises (Spark)

The **Spark (Arduino)** theme uses the same workbench as the other
themes, with build output in the terminal's place and the serial monitor in
the controls pane's place:

```
EXPLORER | [Instructions] [main.ino] Build & Run  Stop | 3D view
         |                                             |
         |                                             +----------------------------
         +---------------------------------------------+ SERIAL MONITOR  Restart Pause
MY CODE  | BUILD OUTPUT                                | (output, and a line to send)
```

- **Build & Run** compiles the sketch `main.ino` as the Arduino IDE does
  (C++, `#include <Arduino.h>` and function prototypes added; or a
  register-level `int main(void)` with `<avr/io.h>` and `ISR()`), with the
  kit's libraries (TRSensors, Adafruit_SSD1306/GFX, Adafruit_NeoPixel, Wire),
  so Waveshare's AlphaBot2 demo sketches build and run as they are. It shows the
  compiler's messages in BUILD OUTPUT (an error marks its line), and runs the
  program on the emulated board: one millisecond of MCU time, then one of
  physics.
- **SERIAL MONITOR** shows `Serial` and `printf` output and sends a line to
  `Serial.read()`, like the Arduino IDE's. As on the real robot, what the
  sensors read is visible only if the program prints it. **Restart** (the
  board's reset button) and **Pause** (the MCU too) are in its bar.
- The robot's joystick and IR remote are on the keyboard (outside text boxes):
  arrow keys and **Enter** are the joystick, **0–9** the remote.
- The compiler (clang 8 to WebAssembly) needs the same secure,
  cross-origin-isolated page as Python. One difference from the chip stays:
  `int` is 32 bits here (16 on the ATmega328P).

## Keeping code

Like eY-Web-Lab's studio, **MY CODE** in the Explorer keeps every exercise's
code three ways (Python and C alike):

- **Saved in this browser**, automatically, as you type, with the time of the
  last save. **Remove my saved code from this browser** clears it.
- **Download** gives all of it as one `.zip` (`e-yugma/<theme>/<exercise>/main.ino`);
  **Upload** brings such a `.zip` back.
- **Link a folder** (Chrome and Edge) also writes each save to a folder on the
  computer; **Load changes** brings files edited there back into the editor.

## Writing an exercise

The full guide (settings, instructions, scenes, ROS 2, Python, testing,
publishing) is in [playground/docs/writing-exercises.md](playground/docs/writing-exercises.md).

In short: add a folder inside a theme folder under `playground/exercises/` (for
example `lerobot-so101/07-stack-two-cubes/`) with an `exercise.md` and a scene
XML. Its id is `theme/folder`; the Explorer lists it automatically (after
`npm run index`, which `npm run dev`, `build` and `test` run for you).

```markdown
---
title: Hello SO-101              # required
scene: scene.xml                 # required: the MJCF file to load
files:                           # VFS path: URL relative to this folder
  scene.xml: scene.xml
  so101.xml: ../../../robots/so101/so101.xml
  assets/: ../../../robots/so101/assets/   # trailing / mounts a whole folder
controls:
  units: deg                     # deg (default) or rad, for sliders and initial
  hide: [gripper]                # actuators without a slider
  labels: { shoulder_pan: "Base (pan)" }
  input: both                    # sliders | boxes | both (default): how angles are set
initial: { shoulder_lift: -30 }  # joint: value, applied on load and Restart
camera:                          # MuJoCo world coordinates (z-up)
  position: [0.75, 0.55, 0.45]
  target: [0.1, 0, 0.15]
---

## Goal
Instructions in Markdown. Images next to exercise.md work: ![map](map.png)
```

Meshes (`.stl`, `.obj`, `.msh`) under `playground/robots/` are published gzipped
(`npm run index` writes `x.stl.gz` and lists it in the folder's `files.json`);
the app unzips them in the browser. This cuts the SO-101 download from 18 MB
to 7 MB, because GitHub Pages does not compress `.stl` files itself.

Each joint gets a slider and a number box. Type an exact angle in the box and
press Enter (or click away) to move the joint there; the arrow keys step it by
0.1° (0.01 rad). Values outside the joint's range are clamped to the limit.
Use `input: boxes` for exercises where participants should type exact angles
(e.g. forward kinematics), or `input: sliders` to hide the boxes.

Mistakes are reported with the line number in `exercise.md`, e.g.
`line 7: initial.elbow is not a joint in this scene`. Raw HTML in the
Markdown is shown as text, never run.

`npm test` compiles every exercise, checks it holds its initial pose for 2 s
without blowing up, and runs every Python starter. Run it, and
`npx playwright test`, before a pull request: CI runs no tests.

## Loading your own scene

Drag a folder or `.zip` onto the page, or use **Open** (a `.zip` file or a folder).
It needs one of:

- an `exercise.md` (as above). Files it lists that are not in the drop are
  fetched from the app, so `../../../robots/so101/so101.xml` works without
  uploading the meshes;
- a `scene.xml`;
- exactly one `.xml` file at the top level.

MJCF tip: a scene that includes `so101.xml` is in radians (that file sets
`<compiler angle="radian"/>`). A scene without it reads angles in degrees
unless you add that line.

Rendering: geom colours and material colours are drawn, and so are 2D
textures on meshes that carry texture coordinates (e.g. a colour atlas on an
`.obj`/`.msh` mesh) and on finite planes. Not drawn yet: skyboxes, textures on
infinite planes and boxes, and height fields (they still take part in the
physics).

## Hosting (e-yantra.org)

Python exercises need a secure, cross-origin-isolated page. On the production server:

- Serve the app over HTTPS. It works from a subdomain or a sub-path.
- Send these two headers on every app file:
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`.
  Without them, the app's service worker adds them and the first visit reloads once.
- Serve `.wasm` as `application/wasm`.
- Enable gzip or brotli for `.wasm`, `.js` and `.json`.

`npm run serve:lan` serves plain HTTP on the LAN. The simulator works there, but Python does not: browsers allow it only on secure pages.
Isolation also blocks images from other websites in exercise instructions, so keep images in the exercise folder.

## Before the workshop

Check on: Chrome on Windows, Safari on macOS, Firefox on Linux, and the
slowest laptop you can find.

## Subdirectories & System Boundaries

- `packages/core/` (`@simlab/core`) — the app:
  - [src](./packages/core/src/README.md) — engine, renderer, ROS 2 graph, MQTT broker, Python
    bridge, pads, policies, brains, exercise loading and the workbench UI.
  - [python](./packages/core/python/README.md) — the Python packages loaded into Pyodide:
    `rclpy`, `paho` and `simlab`.
  - [public](./packages/core/public/README.md) — brand images, vendored runtime files and `sw.js`.
  - [scripts](./packages/core/scripts/README.md) — `simlab` (index, dev, build, preview against a
    content folder) and the build-time scripts it runs.
  - [tests](./packages/core/tests/README.md) — the app's unit and Python tests, the shared test
    helpers, and fixture exercises.
  - `vendor/ros-interfaces/` — ROS 2 `.msg`/`.srv`/`.action` definitions vendored by
    `scripts/fetch-ros-interfaces.mjs`; see its `PROVENANCE.md`.
  - `index.html`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json` — the page shell and
    build/test configuration.
- `playground/` (`@simlab/playground`) — the content, served at the site root:
  - `exercises/`, `robots/` — exercise themes and robot models (`guides/` and `ros-interfaces/` are optional: a theme adds them when it needs them).
  - `tests/` — exercise, Python starter, robot model, ROS contract and Playwright tests.
  - Themes under development live on `theme/*` branches (hola, khojo, pacbot, forest-airport); `dev` has LeRobot SO-101, Spark and Microduck.
  - `docs/` — the exercise-writing guide, the ROS interface list and the exercise template.
- [docs](./docs/README.md) — designs and plans.
- `scripts/test-affected.mjs` — runs only the test suites a change touches.
- `documentation/` — a single static `index.html`; no contract file.

## Global Invariants

- `[src/engine/sim.ts:Sim.setCtrl]` throws on a non-finite value; every caller
  (pads, controllers, the Python bridge) must validate before writing.
- `[src/engine/sim.ts:Sim.advance]` throws when a control loop is set; a
  brain-driven exercise must use `Sim.advanceAsync`.
- `[src/engine/sim.ts:Sim.generation]` increments on reset and dispose; async
  work must compare it before writing back.
- `[src/exercise/manifest.ts:RESERVED_NODES]` reserves `simulator` and
  `joint_state_broadcaster`; an exercise cannot declare controllers with those
  names.
- `[src/ros/graph.ts:Graph.createService]` allows one server per service; a
  second throws `GraphError`.
- `[src/ros/graph.ts:incompatiblePolicy]` enforces ROS 2 QoS compatibility; an
  incompatible subscription receives nothing.
- `[src/exercise/markdown.ts:renderMarkdown]` escapes raw HTML and blocks
  non-`http(s)`/`mailto` schemes; `blob:` is allowed only for images.
- `[src/python/inbox.ts]` and `[src/python/worker-core.ts]` must stay erasable
  TypeScript with explicit `.ts` imports, because the worker is loaded without a
  transform step.
- `[scripts/build-index.mjs:writeExerciseIndex]` applies the same id rule as
  `isValidExerciseId` in `src/exercise/loader.ts`; the app refuses ids the two
  would disagree on.
- `[scripts/sync-pyodide.mjs]` keeps the same file list as `PYODIDE_FILES` in
  `src/python/assets.ts` and the same wheels as `NUMPY_WHEEL` and
  `OPENCV_WHEEL` there.
- `[packages/core/public/sw.js:withIsolation]` adds the cross-origin isolation headers Python
  needs; without them the app reloads once to pick them up.

## Global Side Effects

- `[src/main.ts:boot]` fetches the MuJoCo WASM binary,
  `vendor/ros/interfaces.json` and `exercises/index.json`.
- `[src/main.ts:openExercise]` mutates the shared ROS graph (disposes and
  re-attaches `SimRos`), resets the shared MQTT broker, and replaces the
  viewer's mirror, overlay and cameras.
- `[src/session.ts:Session.activate]` disposes the previous `Sim`, freeing its
  MuJoCo memory.
- `[src/main.ts:setupPython]` creates a `Worker` and downloads the Pyodide
  assets and wheels in the background.
- `[src/offline.ts:warmOfflineCache]` posts a `warm` message to the service
  worker with every URL the app needs.
- `[packages/core/public/sw.js:activate]` deletes stale `simlab-*` cache buckets and takes
  control of open clients.
- `npm run index` (`simlab index --content playground`) writes `playground/exercises/index.json`,
  `playground/robots/**/files.json`, gzipped meshes, `packages/core/public/vendor/ros/interfaces.json`
  and `packages/core/public/vendor/python/simlab.zip`.
- `npm install` copies `mujoco.wasm` and the Pyodide files into `packages/core/public/vendor/` and downloads the C compiler (wasm-clang, ~60 MB)
  and downloads the numpy and OpenCV wheels.

## System Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
- Browser tests: `npm run test:e2e` (needs Google Chrome installed)
- Build: `npm run build`
