# physical-ai-sim-lab — Part 1: browser MuJoCo sim with the SO-101

Date: 2026-10-13
Status: draft, awaiting review

## Purpose

A physical AI workshop built around the LeRobot SO-101 arm needs a simulator
that participants open in a browser with nothing to install. MuJoCo runs on
each participant's own laptop: physics in WebAssembly on the CPU, rendering
on the GPU via WebGL. The same page serves as the instructor's live demo and
as each participant's workspace.

The app is generic. An *exercise* (a scene, its controls and its
instructions) is a Markdown file plus a scene, not code, so the workshop can progress from "move the arm" to richer scenes and
environments by adding exercise folders, and participants can load their own
MJCF scenes.

Part 1 (this spec) is the simulator and joint-angle sliders. There is no
participant code in Part 1. Part 2 (separate spec, later) adds an in-browser
Python interpreter (Pyodide) and possibly an rclpy-like pub/sub layer. Part 1
must leave a clean seam for that, and nothing more.

## Success criteria

1. Opening the deployed URL on a stock laptop (Chrome, Edge or Firefox; also
   checked on Safari/macOS) shows the SO-101 in a 3D scene within ~10 s on
   first load, with no install.
2. One slider per actuator moves the corresponding joint, and the arm holds
   the commanded pose under gravity.
3. `?exercise=<id>` loads a named exercise; a dropdown switches exercises;
   dragging a folder or `.zip` containing an MJCF scene loads it.
4. A new exercise needs only a folder with `exercise.md` and a scene XML,
   with no app code changes. Its Markdown instructions render in the panel.
5. An invalid scene shows MuJoCo's compile error in the UI, not a blank page.
6. `npm run build` produces a static `dist/` that works from GitHub Pages and
   from a plain LAN static server.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Physics | `@mujoco/mujoco` **pinned to 3.14.0**, single-threaded build | Official DeepMind bindings. Upstream labels them WIP, so pin and upgrade deliberately. Single-thread needs no COOP/COEP headers, so it works on GitHub Pages. 3.14.0 already runs in so101-kinematics and eygym. |
| Rendering | `three` pinned (0.186.x), `WebGLRenderer`, `OrbitControls` | Mature and universal. WebGPU can be added later behind the same renderer module. |
| Robot model | MuJoCo Menagerie `robotstudio_so101`, vendored at commit `0059d4335f8156206f63a35662313385f7ad6d74` | DeepMind-curated, Apache 2.0, derived from TheRobotStudio's `so101_new_calib.xml` with primitive collision geoms and tuned gripper contacts. Same joint names as the hardware twin in `mhs-servo-driver`. |
| Build | Vite + TypeScript, no UI framework | Smallest maintainable stack. Vite serves `.wasm` and does static builds. |
| Zip loading | `fflate` | Tiny, dependency-free. |
| Exercise files | `exercise.md`: YAML front matter (settings) + Markdown body (instructions). Parsed with `yaml`, rendered with `marked` with **raw HTML disabled** | Instructors write instructions like a handout; one file per exercise; renders on GitHub; Part 2 starter code fits as a fenced block. Raw HTML off because participants may load zips from others. ~40 KB gzipped for both libraries. |
| Hosting | Primary: GitHub Pages (CDN). Backup: `npm run serve:lan` from the instructor laptop | First load is ~9 MB gzipped per participant (≈2.5 MB wasm + ≈6 MB meshes); a CDN absorbs 100+ simultaneous loads, venue Wi-Fi to one laptop may not. |
| Assets | Everything self-hosted, no CDN at runtime | Works offline on the LAN backup. |

Runtime dependencies: `@mujoco/mujoco`, `three`, `fflate`, `yaml`, `marked`.
Nothing else.

## Architecture

```
physical-ai-sim-lab/
  index.html
  src/
    main.ts              boot: pick exercise, wire engine + render + ui
    engine/
      mujoco.ts          load wasm once; MjVFS helpers; model compile with error capture
      sim.ts             Sim class: model/data lifecycle, real-time step loop, public API
    render/
      viewer.ts          three.js scene, camera, lights, OrbitControls, resize
      geoms.ts           build three meshes from model geoms; per-frame pose sync (z-up -> y-up)
    exercise/
      manifest.ts        split exercise.md into front matter + body; validate front matter
      loader.ts          fetch-by-id, folder drop, zip drop -> {manifest, body, files}
      markdown.ts        render body with marked (raw HTML escaped), resolve image/link paths
    ui/
      panel.ts           title + rendered instructions, sliders auto-built from actuators, buttons, readouts
      errors.ts          error banner
  public/
    robots/so101/        vendored Menagerie files (so101.xml, assets/*.stl, LICENSE, PROVENANCE.md)
    exercises/
      index.json         generated: exercise ids + titles (for the dropdown)
      01-hello-arm/      exercise.md, scene.xml
      02-cube-on-table/  exercise.md, scene.xml
  scripts/
    build-index.mjs      generate exercises/index.json and robots/*/assets/files.json
    sync-mujoco.mjs      copy mujoco.wasm into public/vendor/mujoco/
  tests/unit/            Vitest unit tests (Node; jsdom for ui/)
  tests/exercises/       Vitest: compile + step every shipped exercise
  tests/e2e/             Playwright browser smoke test with screenshot
```

Each unit has one job and talks to the others through narrow interfaces:

- **engine** knows MuJoCo and nothing about three.js or the DOM.
- **render** reads `model`/`data` from a `Sim` and draws. It never writes to the sim.
- **ui** only calls the `Sim` API below.
- **exercise** turns a source (id, folder, zip) into `{manifest, body, files: Map<path, Uint8Array>}`. It knows nothing about MuJoCo.

### The `Sim` API (the seam Part 2 plugs into)

```ts
class Sim {
  static load(mj: MainModule, files: Map<string, Uint8Array>, scenePath: string): Sim
  readonly jointNames: string[]                // named hinge/slide joints
  readonly actuators: { name: string; joint: string | null; ctrlMin: number; ctrlMax: number }[]
  getJoints(): Record<string, number>          // joint name -> qpos (rad), hinge/slide only
  setCtrl(name: string, value: number): void   // clamped to ctrlrange
  getCtrl(): Record<string, number>
  setInitial(pose: Record<string, number>): void // joint name -> rad; unknown joint throws
  reset(): void                                // mj_resetData, then apply initial pose; resumes
  advance(wallDt: number): number              // step toward wall-clock time; returns steps taken
  pause(): void; resume(): void; readonly paused: boolean
  onStep(cb: () => void): () => void           // returns unsubscribe
  onUnstable(cb: () => void): () => void       // fired when MuJoCo hits a bad state
  dispose(): void                              // .delete() every Embind object
}
```

Sliders call `setCtrl`. In Part 2, Python calls the same methods through a
bridge. Part 1 adds nothing Python-specific.

### Data flow

1. `main.ts` reads `?exercise=` (default `01-hello-arm`), the loader fetches
   `exercises/<id>/exercise.md`, parses the front matter, and fetches every
   file it lists.
2. Files are written into a fresh `MjVFS`; `Sim.load` compiles the scene.
   On a compile error, MuJoCo's message goes to the error banner and the
   previous exercise (if any) stays loaded.
3. The viewer builds meshes from the model; the panel renders the Markdown
   body and builds sliders from `sim.actuators`.
4. Each animation frame: the sim adds the frame's wall-clock time (capped
   at 0.1 s) to a lag accumulator and steps while the lag covers a timestep.
   Stepping stops after a 10 ms budget per frame and the remaining lag is
   dropped, so a slow laptop runs the sim slower instead of freezing. Then
   the viewer syncs geom poses and renders.
5. Switching exercise disposes the old `Sim` and viewer meshes first, to
   avoid Embind memory leaks.

## Exercise format

`exercise.md` — YAML front matter for settings, Markdown body for the
instructions shown in the panel:

````markdown
---
title: Hello SO-101
scene: scene.xml
files:
  scene.xml: scene.xml
  so101.xml: ../../robots/so101/so101.xml
  assets/: ../../robots/so101/assets/
controls:
  units: deg
  hide: []
  labels: { shoulder_pan: "Base (pan)" }
initial: { shoulder_lift: -30, elbow_flex: 45 }
camera: { position: [0.6, 0.4, 0.5], target: [0, 0, 0.15] }
---

## Goal
Move each joint with its slider and watch which way it turns.

![joint map](joints.png)

1. Move **Base (pan)** to +45°. Which way did the arm turn?
2. Raise the arm using only **shoulder_lift** and **elbow_flex**.
````

### Front matter

- `files` maps VFS path -> URL relative to the exercise folder. A key ending
  in `/` mounts a directory; since static servers cannot list directories,
  the build writes a `files.json` listing into each `robots/<name>/assets/`
  folder and the loader reads it.
- `controls.units` is `"deg"` or `"rad"`; it only affects the slider display.
  `hide` removes sliders by actuator name; `labels` renames them.
- `initial` is joint name -> value in `controls.units`. On reset, both qpos
  and the matching actuator ctrl are set, so the arm starts there and holds.
- `camera` is in MuJoCo world coordinates (z-up). Optional; a default frames
  the model's bounding box.
- Only `title` and `scene` are required. Unknown keys are an error (catches
  typos such as `intial`). Validation errors name the key and the YAML line
  number, e.g. `line 7: initial.elbow is not a joint in this scene`.
- A dropped folder or zip is treated as if it lived at
  `exercises/<name>/`: every dropped file is mounted at its relative path,
  and a `files` entry not present in the drop is fetched from the app (so a
  dropped `exercise.md` can still use `../../robots/so101/so101.xml`
  without uploading the meshes). Paths that escape the drop root (`../`,
  absolute) are rejected. A single wrapping top-level folder (what zipping
  a folder produces) is stripped.
- A dropped folder or zip with no `exercise.md` is accepted if it contains exactly one top-level `.xml`
  (or a file named `scene.xml`), with every file in it mounted at its
  relative path.

### Markdown body

- Rendered with `marked` (GitHub-flavoured Markdown). Raw HTML in the body is
  escaped and shown as text, never executed, because participants may load
  zips from others. `javascript:` links are dropped.
- Relative image and link paths resolve against the exercise folder; for a
  dropped folder or zip they resolve to blob URLs of the dropped files.
  External links open in a new tab.
- Fenced code blocks are displayed only. Tagged fences (for example
  ` ```python starter `) are reserved for Part 2 and shown as plain code in
  Part 1.
- No maths rendering in Part 1 (KaTeX can be added if an exercise needs it).

### Starter exercises

- **01-hello-arm** — Menagerie `scene.xml` (SO-101 + floor), all six sliders.
- **02-cube-on-table** — our own `scene.xml`, adapted from Menagerie
  `scene_box.xml` (whose cube sits at 0.5 m, out of reach, with no table):
  the arm, a static table-top box, and a free 4 cm cube placed ~0.22 m in
  front of the base, within reach. Proves scenes are generic and that
  contacts work.

## Error handling

- No WebGL: clear message naming the requirement, instead of a three.js exception.
- Wasm fails to load: message with the URL that failed.
- Front matter invalid (bad YAML or schema) or a listed file 404s: banner
  naming the line, field or file.
- MJCF compile error: MuJoCo's error string in the banner.
- Simulation instability: MuJoCo resets the data itself when it hits a bad
  state (NaN/huge qpos), which shows up as `data.time` going backwards. The
  sim detects that, pauses, and the UI shows a banner with a Reset button.

## Testing

- `tests/exercises/check-exercises.test.ts` (Vitest in Node, same `@mujoco/mujoco` package): for
  every exercise in `index.json`, compile the scene, apply `initial`, step
  2 s of sim time, assert no NaN, and assert each actuator reaches its
  `initial` target within 0.05 rad. Runs in CI on every push.
- Unit tests (Vitest) for front matter parsing and validation (including
  line numbers in errors), the loader's path resolution, and Markdown
  rendering (raw HTML escaped, `javascript:` links dropped, image paths
  resolved). No MuJoCo needed.
- `tests/e2e/smoke.mjs` (Playwright, headless Chromium using its software
  WebGL renderer, so it runs without a GPU): load each exercise, assert the
  instructions rendered, move one slider, assert the joint readout changes,
  and capture a screenshot.
- Pre-workshop manual check: Chrome on Windows, Safari on macOS, Firefox on
  Linux, and one low-end laptop.

## Out of scope for Part 1

- Participant code of any kind (Python, JavaScript), the code editor, ROS.
- Maths in Markdown (KaTeX), WebGPU renderer, multi-threaded MuJoCo, mouse perturbation of bodies.
- Accounts, saving work, scoring.
- Mesh decimation (revisit if first-load size becomes a problem).
