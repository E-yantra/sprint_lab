# tests

## Overview
The core package's tests. `tests/unit/` holds the vitest unit tests and
`tests/python/` runs the rclpy/paho shims under Node. They open core's own fixture
exercises (`fixtures/content/exercises/`), never the playground's, and read the
robot models in `playground/robots/` as shared test assets. Exercise, starter,
robot-model, Forest Airport, ROS contract and browser tests live in
`playground/tests/`, which imports the helpers here as `@simlab/core/tests/...`.

## Subdirectories & Boundaries
- `unit/` — vitest unit tests, one folder per `src/` subsystem.
- [python](./python/README.md) — the Python harness (shared with the playground)
  and the rclpy, paho and MQTT tests.
- [fixtures](./fixtures/README.md) — fixture exercises (`content/exercises/`) and
  shared JSON.
- `helpers.ts` — shared helpers: `repoPath` (this package), `exercisePath`,
  `robotPath`, `playgroundPath`, `dependencyPath`, `enc`, `so101Files`,
  `memoryFetch`, `makeExercise`, `publicFetch`, `testInterfaces`, `FRAME`,
  `openExercise`, `stepFor`, `memoryStorage`, `duckFiles`. Exercises come from
  `SIMLAB_EXERCISES` when set (the playground's vitest config sets it), else
  from the fixtures.
- `compile-once.ts` — compiles each scene once per test file.
- `onnx-builder.ts` — builds small ONNX models for the policy tests.

## Invariants
- `npm test -w @simlab/core` runs `pretest` (`simlab index --content ../../playground`)
  first, so the robot folder listings and the generated interfaces exist.
- `vitest.config.ts` sets a 30 s per-test timeout; the Python tests rely on it.
- A fixture exercise does not follow the playground: change it only with the
  tests that use it.

## Side Effects
- `simlab index` writes the playground's listings and core's `public/vendor/` before the tests run.
- The Python tests spawn worker threads and load Pyodide; most tests load the
  MuJoCo WASM module.

## Verification
- Run: `npm test`
- Browser tests: `npm run test:e2e`
