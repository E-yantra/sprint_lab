# tests/python

## Overview
Runs the app's real Python stack under Node: the worker code from
`src/python/worker-core.ts` in a worker thread, the Pyodide files the app
serves, and a real ROS graph. The tests drive the simulation clock themselves,
so a starter that would take minutes of wall time runs in seconds.

## Interface
- `[harness.ts:PyHarness]` — the test rig: a `PythonRuntime`, an `MqttBroker`, a
  `Graph`, a controllable sim clock (`time`, `speed`, `onTick`) and captured
  output lines.
- `[harness.ts:nodeWorker]` — builds a `WorkerLike` around `node-worker.mjs`;
  throws when `public/vendor/pyodide/` is missing.
- `[harness.ts:PY_ASSETS]` — the Pyodide index URL, the `simlab.zip` library URL
  and the interfaces URL.
- `[harness.ts:Line]` — one captured output line (`stream`, `text`).
- `[node-worker.mjs]` — the worker entry: calls `startWorker` from
  `src/python/worker-core.ts` with `loadPyodide` and a file reader.
- `[theme-starters.ts:pythonExercises]` — the Python exercises of a theme, read
  from the generated `playground/exercises/index.json`.
- `[theme-starters.ts:expectStarterRan]` — asserts a starter ran without an
  import error, exception or `[ERROR]`/`[FATAL]` log, allowing the boilerplate's
  own TODO error.
- `[theme-starters.ts:TODO_ERRORS]`, `[theme-starters.ts:STARTER_SECONDS]` — the
  known TODO errors per exercise id, and the 3 s of sim time each starter runs.

## Invariants
- `PY_ASSETS` must point at files that `npm install` produced; the harness fails
  loudly rather than silently skipping.
- `theme-starters.ts` reads `playground/exercises/index.json`, which only exists
  after `npm run index` (the `pretest` script runs it).
- The clock is driven by the test, not by wall time, so assertions on sim time
  are deterministic.

## Side Effects
- Spawns worker threads and loads a multi-megabyte WASM runtime per harness.
- Opens MQTT broker state in memory; no network sockets are opened.

## Verification
- Run: `npm test`
