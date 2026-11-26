# Policy

## Overview

ONNX policy inference in the browser. `Policy` wraps an `onnxruntime-web` session with the validation the
brains rely on, `browser-ort` configures the WASM backend, and `onnx-meta` reads the metadata a model carries
(observation names, action names) straight out of the protobuf.

| File | Role |
| --- | --- |
| `policy.ts` | `Policy`: load, validate, run, release, smoke-test |
| `browser-ort.ts` | `browserOrt()`: WASM-only, single-threaded runtime |
| `onnx-meta.ts` | `readOnnxMetadata(bytes)`: metadata_props from the ONNX protobuf |

## Interface

### Policy (`policy.ts`)

- `Ort` — the minimal `onnxruntime-web` surface the loader needs.
- `PolicyError` — a model that fails validation.
- `PolicyRuntimeError` — the runtime itself failed to start (e.g. offline before its first download).
- `PolicyExpect` — expected input/output widths and observation names.
- `PolicyLike` — the interface brains depend on (`run`, `release`).
- `Policy` — `static load`, `run`, `release`, `smokeTest`.

### Runtime (`browser-ort.ts`)

- `ORT_WASM_URL` — the WASM asset URL, also warmed into the offline cache.
- `browserOrt()` — returns a configured `Ort` (WASM backend, one thread).

### Metadata (`onnx-meta.ts`)

- `readOnnxMetadata(bytes)` — parses field 14 (`metadata_props`) of the ONNX protobuf.

## Invariants

- `[policy.ts:Policy.load]` requires exactly one input and one output; a model with more is rejected with
  `PolicyError`.
- `[policy.ts:Policy.load]` checks the input/output widths against `PolicyExpect` and the model's
  `observation_names` metadata.
- `[policy.ts:Policy.smokeTest]` runs the model on zeros plus two seeded noise inputs and rejects it when the
  outputs are non-finite or identical across inputs — a model that ignores its input would otherwise look fine.
- `[policy.ts:PolicyRuntimeError]` is thrown only when the runtime cannot start; `src/main.ts` treats it as a
  recoverable condition and opens the robot holding its home pose.
- `[browser-ort.ts:browserOrt]` pins the WASM backend and one thread, because the page has no cross-origin
  isolation for threads.
- `[onnx-meta.ts:readOnnxMetadata]` returns an empty map for a model without metadata rather than throwing.

## Side Effects

- `[policy.ts:Policy.load]` allocates an inference session and its WASM memory; `release` frees it.
- `[policy.ts:Policy.run]` is synchronous from the caller's point of view but settles without yielding to the
  event loop, which is why the frame loop awaits it inside `Sim.advanceAsync`.
- `[browser-ort.ts:ORT_WASM_URL]` is fetched on first use and added to the offline warm-up list.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
