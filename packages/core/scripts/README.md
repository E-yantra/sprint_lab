# scripts

## Overview
Build-time and maintainer scripts. `npm run index` runs `build-index.mjs`,
`gen-interfaces.mjs` and `pack-python.mjs` before `dev`, `build` and `test`;
`npm install` runs `sync-mujoco.mjs` and `sync-pyodide.mjs` as `postinstall`.
The rest are run by hand.

## Interface
- `[build-index.mjs:writeAssetListings]` — writes `files.json` in every folder
  under `playground/robots/`, gzips meshes (`x.stl` -> `x.stl.gz`) and honours each
  folder's `.indexignore`.
- `[build-index.mjs:writeExerciseIndex]` — writes
  `playground/exercises/index.json` from theme folders (`theme.yaml`) and loose
  exercise folders.
- `[build-index.mjs:checkId]` — rejects folder names that are not valid
  exercise ids.
- `[build-index.mjs:readEntry]` — reads an exercise's `title` and `python` flag
  from its front matter.
- `[rosidl.mjs:parseMessage]` — parses one `.msg`/`.srv`/`.action` definition.
- `[rosidl.mjs:buildRegistry]` — builds the registry for a tree of interface
  packages.
- `[rosidl.mjs:writeInterfaces]` — writes `public/vendor/ros/interfaces.json`.
- `[rosidl.mjs:PRIMITIVES]`, `[rosidl.mjs:IdlError]` — the primitive type set
  and the parse error type.
- `[gen-interfaces.mjs]` — entry point: `writeInterfaces(vendor/ros-interfaces,
  public/vendor/ros)`.
- `[pack-python.mjs:packPython]` — zips every `.py` under `python/` into
  `public/vendor/python/simlab.zip` with a fixed mtime so builds are
  reproducible.
- `[sync-mujoco.mjs]` — copies `mujoco.wasm` from `node_modules/@mujoco/mujoco`
  into `public/vendor/mujoco/`.
- `[sync-pyodide.mjs]` — copies the pinned Pyodide files into
  `public/vendor/pyodide/` and downloads the numpy and OpenCV wheels named by
  its lock file, verifying each checksum.
- `[fetch-ros-interfaces.mjs:SOURCES]` — the ROS 2 releases and theme repos
  vendored into `vendor/ros-interfaces/`; also writes that folder's
  `PROVENANCE.md`.
- `[gen-forest-airport.mjs:generate]` — regenerates every Forest Airport output
  from `forest-airport/geometry.mjs`.
- `[forest-airport/README.md](./forest-airport/README.md)` — the arena
  generators.

## Invariants
- `build-index.mjs` applies the same id rule as `isValidExerciseId` in
  `src/exercise/loader.ts`; the app refuses ids the script would accept only if
  the two drift.
- `packPython` skips `__pycache__` and dot-files, and writes a fixed
  `mtime` (2026-01-01) so the zip is byte-identical between builds.
- `sync-pyodide.mjs` keeps the same file list as `PYODIDE_FILES` in
  `src/python/assets.ts` and the same wheels as `NUMPY_WHEEL` and
  `OPENCV_WHEEL` there.
- `sync-mujoco.mjs` and `sync-pyodide.mjs` exit 0 with a warning when
  `node_modules` is missing, so a partial install does not fail.
- `gzipCopy` skips a mesh whose `.gz` is newer than the source.

## Side Effects
- Writes into `public/`: `exercises/index.json`, `robots/**/files.json`,
  `robots/**/*.gz`, `vendor/ros/interfaces.json`,
  `vendor/python/simlab.zip`, `vendor/mujoco/mujoco.wasm` and
  `vendor/pyodide/*`.
- `fetch-ros-interfaces.mjs` deletes and rewrites `vendor/ros-interfaces/`, and
  needs `curl`, `tar` and an authenticated `gh` on `PATH`.
- `sync-pyodide.mjs` downloads wheels from `cdn.jsdelivr.net`.
- `gen-forest-airport.mjs` overwrites `playground/robots/forest-airport/` and
  `playground/guides/forest-airport/tape-guide.html`.

## Verification
- Run: `npm test`
