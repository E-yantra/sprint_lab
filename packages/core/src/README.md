# physical-ai-sim-lab Blueprint

## System Overview

A browser-based physical AI simulator: MuJoCo compiled to WASM runs the physics, three.js draws it, Pyodide
runs student Python, and an in-page ROS 2 graph plus MQTT broker give the programs something to talk to. The
whole app is a single Vite/TypeScript page; there is no server component.

The layers, bottom-up:

```mermaid
graph TD
  engine[engine: MuJoCo WASM + Sim] --> render[render: three.js viewer, geoms, overlays]
  engine --> ros[ros: graph, messages, actions, controllers]
  engine --> pad[pad: manual control laws]
  engine --> brains[brains: ONNX policy control loops]
  policy[policy: onnxruntime-web] --> brains
  exercise[exercise: manifest, loader, markdown] --> main[main.ts: boot + frame loop]
  ros --> python[python: Pyodide worker bridge]
  mqtt[mqtt: broker + mosquitto CLI] --> python
  ros --> ui[ui: workbench]
  python --> ui
  render --> ui
  ui --> main
  session[session.ts: active exercise] --> main
  offline[offline.ts: service worker cache] --> main
```

`src/main.ts` is the composition root: it loads MuJoCo, builds the `Graph`, constructs every UI component,
attaches the exercise's controllers and brain, and runs the frame loop that steps the sim and redraws.

## Local Interface & Invariants

### Entry point (`main.ts`)

- `boot()` — the async boot sequence: WebGL check, offline registration, MuJoCo load, ROS interfaces load,
  viewer/panels/terminal construction, exercise index load, first exercise open.
- `frame(dt)` — one frame: manual input, then `Sim.advance` or `Sim.advanceAsync`, then `afterStep`.
- `afterStep(sim)` — ticks ROS and Python clocks, syncs the mirror/overlay/cameras, updates the panels.
- `openExercise(load, codeKey)` — loads and activates an exercise; on failure the previous one keeps running.
- `switchTo(id, history)`, `openDropped(dropped)`, `resetSim()`, `togglePause()`, `runStarter()`.
- `setupWorkbench()`, `setupPython()`, `setupPopOuts()`, `setupDrops()`, `setupManual(sim, controls)`.
- `window.simLab` — the test hook: `session`, `mirror`, `overlay`, `viewer`, `graph`, `ros2(line, ms)`,
  `python.state()`.
- `JOINT_RATE` (π/3 rad/s) — the keyboard joint nudge rate; Shift doubles it.

### Session (`session.ts`)

- `Active` — `{ sim, exercise }`.
- `Session` — `current`, `activate(exercise, check?)`.

### Offline cache (`offline.ts`)

- `registerOfflineCache()` — registers `./sw.js` when the browser supports service workers.
- `exerciseFileUrls(exerciseUrls, fetchBytes)` — records every URL an exercise needs.
- `warmOfflineCache(exerciseUrls, extraUrls?)` — asks the service worker to keep those URLs offline.

### Invariants

- `[main.ts:boot]` returns early with a banner when `hasWebGL()` is false; nothing else is constructed.
- `[main.ts:openExercise]` compiles and validates the new exercise before disposing the old one, so a broken drop
  never leaves the page empty. The one exception is an out-of-memory `SceneError`, where the old sim is disposed
  first because the 512 MB HolA scenes need the heap in one piece.
- `[main.ts:openExercise]` uses `LatestOnly` to drop an overtaken load; a stale load never activates.
- `[main.ts:frame]` sets `framing` while awaiting `Sim.advanceAsync`, so a frame whose step awaits a policy only
  draws and never starts a second step.
- `[main.ts:openExercise]` releases the overlays' MuJoCo memory (`setLayers([])`, `setLabels('none')`) before
  compiling a new scene.
- `[session.ts:Session.activate]` runs `validateNames` and the optional brain check before swapping the active
  exercise; any error disposes the new sim and rethrows.
- `[session.ts:Session.activate]` applies the manifest's `initial` joint values (converted with `toRadians`) and
  its keyframe, then resets.
- `[main.ts:setupPython]` refuses to start the runtime when `pythonUnavailable(window)` returns a reason, and
  shows that reason instead.
- `[main.ts:reloadIntoIsolation]` reloads at most once per `RELOAD_GUARD_MS` to pick up the service worker's
  isolation headers.
- `[offline.ts:registerOfflineCache]` and `[offline.ts:warmOfflineCache]` are production-only and best-effort; a
  failure never blocks the app.
- `[main.ts:setupManual]` hides every actuator from the sliders when the pad kind is `duck`, because the brain
  drives all servos.

## Subdirectories & System Boundaries

- Brains: [./brains/README.md](./brains/README.md) - Learned robot controllers; currently the Microduck quadruped
  brain, which implements the engine's `ControlLoop`.
- Engine: [./engine/README.md](./engine/README.md) - MuJoCo WASM loading, scene compilation, and `Sim`, the single
  owner of physics state.
- Exercise: [./exercise/README.md](./exercise/README.md) - Exercise manifest schema and validation, URL/drop
  loading, file listing, and safe Markdown rendering.
- MQTT: [./mqtt/README.md](./mqtt/README.md) - In-page MQTT broker and the `mosquitto_sub`/`mosquitto_pub` CLI.
- Pad: [./pad/README.md](./pad/README.md) - Manual control: keyboard, on-screen sticks, gamepad, and the per-kind
  control laws.
- Policy: [./policy/README.md](./policy/README.md) - ONNX inference via onnxruntime-web, with model validation and
  metadata reading.
- Python: [./python/README.md](./python/README.md) - Pyodide in a worker, bridged to the ROS graph and MQTT broker
  through a shared-memory inbox.
- Render: [./render/README.md](./render/README.md) - three.js viewer, geom mirror, MuJoCo overlays, cameras, grid
  and presentation looks.
- ROS: [./ros/README.md](./ros/README.md) - The in-page ROS 2 graph, interface registry, actions, parameters,
  clock, and the simulator bridge.
- UI: [./ui/README.md](./ui/README.md) - The VS Code-style workbench: Explorer, editor, terminal, panels, pads,
  splits and pop-outs.

## Global Invariants

- `[engine/sim.ts:Sim.setCtrl]` throws on a non-finite value; every caller (pads, controllers, Python bridge) must
  validate before writing.
- `[engine/sim.ts:Sim.advance]` throws when a control loop is set; a brain-driven exercise must use
  `[engine/sim.ts:Sim.advanceAsync]`.
- `[engine/sim.ts:Sim.generation]` increments on reset and dispose; async work must compare it before writing back.
- `[exercise/manifest.ts:RESERVED_NODES]` reserves `simulator` and `joint_state_broadcaster`; an exercise cannot
  declare controllers with those names.
- `[ros/graph.ts:Graph.createService]` allows one server per service; a second throws `GraphError`.
- `[ros/graph.ts:incompatiblePolicy]` enforces ROS 2 QoS compatibility; an incompatible subscription receives
  nothing.
- `[render/overlay.ts:Overlay]` holds MuJoCo memory only while a layer is on, so scene switches keep the heap
  contiguous.
- `[python/inbox.ts]` and `[python/worker-core.ts]` must stay erasable TypeScript with explicit `.ts` imports,
  because the worker is loaded without a transform step.
- `[exercise/markdown.ts:renderMarkdown]` escapes raw HTML and blocks non-`http(s)`/`mailto` schemes; `blob:` is
  allowed only for images.
- `[ui/editor-group.ts:EditorGroup]` autosaves only the starter file; every other exercise file is read-only.

## Global Side Effects

- `[main.ts:boot]` fetches the MuJoCo WASM binary, `vendor/ros/interfaces.json`, and `exercises/index.json`.
- `[main.ts:openExercise]` mutates the shared `Graph` (disposes and re-attaches `SimRos`), resets the shared
  `MqttBroker`, and replaces the viewer's mirror, overlay and cameras.
- `[main.ts:openExercise]` sets `document.title` and writes `window.simLab` for tests.
- `[main.ts:setupWorkbench]` subscribes the `_console` node to `/rosout` and pipes the logs into the terminal.
- `[main.ts:setupPython]` creates a `Worker` and downloads the Pyodide assets and wheels in the background.
- `[offline.ts:warmOfflineCache]` posts a `warm` message to the service worker with every URL the app needs.
- `[session.ts:Session.activate]` disposes the previous `Sim`, freeing its MuJoCo memory.
- `[main.ts:resetSim]` resets the sim, the brain, the pads, and aborts every running ROS action goal.

## System Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
