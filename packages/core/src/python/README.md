# Python

## Overview

Pyodide in a Web Worker, wired to the simulator's ROS graph and MQTT broker. A student's Python program runs
in the worker; `rclpy` and `paho-mqtt` calls cross back to the page through a shared-memory inbox, so the
program can publish, subscribe, call services and drive the robot without blocking the render loop.

| File | Role |
| --- | --- |
| `assets.ts` | Pyodide version, wheel names, asset URLs |
| `isolation.ts` | Whether Python can run on this page (HTTPS + cross-origin isolation) |
| `worker.ts` | Browser module-worker entry point |
| `worker-core.ts` | The worker's own loop: boot Pyodide, run a program, report results |
| `runtime.ts` | `PythonRuntime`: worker lifecycle, state machine, ticking |
| `host.ts` | `PythonHost`: the page side of the bridge |
| `inbox.ts` | Shared-memory ring buffer and JSON framing |
| `controller.ts` | `PythonController`: what the UI sees (status, run, stop, retry) |

## Interface

### Assets (`assets.ts`)

- `PYODIDE_VERSION` (`'314.0.7'`), `NUMPY_WHEEL`, `OPENCV_WHEEL`, `PYODIDE_FILES`.
- `PythonAssets`, `pythonAssets(base)`, `pythonFileUrls(base)`.

### Isolation (`isolation.ts`)

- `NEEDS_HTTPS`, `NEEDS_ISOLATION` — the reasons Python is unavailable.
- `PageState`, `StorageLike`.
- `pythonUnavailable(page)` — returns the reason, or `null` when Python can run.
- `shouldReloadForIsolation(page, controlled, storage, now)` — whether to reload once so the service worker's
  headers apply.

### Worker (`worker.ts`, `worker-core.ts`)

- `worker.ts` — the module worker entry; calls `startWorker`.
- `BootMessage`, `RunMessage`, `PythonError`, `RunResult`, `WorkerMessage`, `Pyodide`, `LoadPyodide`,
  `FetchBytes`, `WorkerPort`.
- `startWorker(port, loadPyodide, fetchBytes)`.

### Runtime (`runtime.ts`)

- `PythonState`, `FORCED`, `WorkerLike`, `RuntimeOptions`.
- `PythonRuntime` — `state`, `error`, `load`, `run`, `stop`, `tick`, `dispose`.

### Bridge (`host.ts`, `inbox.ts`)

- `PYTHON_OWNER` (`'python'`), `ENDED`, `BridgeOp`, `InboxEvent`.
- `PythonHost` — `handle`, `endRun`.
- `parseFromPython`, `stringifyForPython`, `INBOX_BYTES` (4 MiB), `createInbox`, `InboxWriter`, `InboxReader`.

### Controller (`controller.ts`)

- `RuntimeLike`, `PythonView`, `Program`.
- `PythonController` — `running`, `onState`, `exerciseOpened`, `preload`, `retry`, `stop`, `run`.

## Invariants

- `[isolation.ts:pythonUnavailable]` returns a reason string (never `null`) on an insecure or non-isolated page;
  `src/main.ts` shows it instead of starting the runtime.
- `[isolation.ts:RELOAD_GUARD_MS]` allows at most one isolation reload per minute, so a misconfigured page cannot
  reload in a loop.
- `[inbox.ts:INBOX_BYTES]` bounds the ring buffer; `[inbox.ts:InboxWriter.writeBytes]` returns `false` when an
  event does not fit rather than overwriting unread data, and `[inbox.ts:InboxWriter.maxEventBytes]` is the
  largest event that can ever fit.
- `[inbox.ts:stringifyForPython]` encodes `NaN`/`Infinity` as `$nonfinite`, because JSON cannot carry them.
- `[inbox.ts]` and `[worker-core.ts]` must use only erasable TypeScript syntax and explicit `.ts` imports, since
  the worker is loaded by the browser without a transform step.
- `[runtime.ts:PythonRuntime]` has a single state machine (`idle`, `loading`, `ready`, `running`, `stopping`,
  `failed`); `run` is rejected unless the state is `ready`. "Unavailable" is reported by
  `[isolation.ts:pythonUnavailable]` before a runtime is ever created.
- `[runtime.ts:FLUSH_EVERY_MS]` throttles inbox flushes so a print loop cannot starve the render loop.
- `[host.ts:PythonHost.endRun]` bumps the run counter, so answers that arrive after a run ended are discarded
  rather than delivered to the next program; it also disconnects the run's MQTT clients.
- `[controller.ts:PythonController.running]` is the single source of truth for "a program is driving the robot";
  the UI disables manual control from it.

## Side Effects

- `[runtime.ts:PythonRuntime.load]` creates a `Worker`, downloads the Pyodide assets and the wheels, and
  allocates a `SharedArrayBuffer` inbox.
- `[runtime.ts:PythonRuntime.dispose]` terminates the worker and releases the shared memory.
- `[host.ts:PythonHost.handle]` publishes, subscribes, calls services and sets parameters on the shared `Graph`,
  and publishes/subscribes on the shared `MqttBroker`.
- `[controller.ts:PythonController.run]` writes the program's files into the worker's virtual filesystem and
  starts it; `stop` interrupts it.
- `[runtime.ts:PythonRuntime.tick]` advances the simulated clock the program sees, so `time.sleep` and ROS
  timers follow the physics.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
