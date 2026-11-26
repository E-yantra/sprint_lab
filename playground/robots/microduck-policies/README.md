---
license: apache-2.0
library_name: microduck
pipeline_tag: robotics
---

# Microduck Policies

## Overview
The ONNX policy set a Microduck ships with: walking, standing, the roller mode,
and the one-shot behaviours its buttons run. `manifest.json` describes each
policy's kind, command encoding and training provenance; the app reads it
through `loadBrainPolicies` and `readOnnxMetadata`.

## Interface
- `manifest.json` — `schema_version` 2, `model_api` 1, `obs_len` 61,
  `action_len` 14, `robot` (`model: microduck`, `hw_rev` 1, `servos: xl330`,
  `control_hz` 50) and the `policies` array.
- Perpetual policies: `alpha_walking.onnx`, `velstand.onnx` (the default walk
  policy, `slot: walk`, `entry_pose: standing`), `alpha_stand.onnx`,
  `roller.onnx` (`mode: roller`, `action_scale` 0.8).
- Scripted policy: `alpha_sitstand.onnx` (`name: sitstand`,
  `command.encoding: posture_flag`, `ramp_s` 2.0, `unwind_s` 1.0).
- Episodic policies: `alpha_ground_pick.onnx` (`duration_s` 2.8),
  `roller_crouch.onnx` (`name: crouch`, `duration_s` 3.5, `mode: roller`),
  `roulade.onnx` (`duration_s` 1.0, `chain: true`),
  `ball_kick_left.onnx` (`name: kick_left`, `duration_s` 0.5) and
  `ball_kick_right.onnx` (`name: kick_right`, `duration_s` 0.5).
- `files.json` — the generated folder listing the app mounts for `files:`
  entries that name a whole folder.
- `PROVENANCE.md` — upstream source, revision and license.

## Invariants
- Every policy is `obs[1,61] -> actions[1,14]` and runs at 50 Hz; `obs_len` and
  `action_len` in `manifest.json` must match the models.
- `velstand.onnx` is the default walk policy since v5; there is no separate
  standing network.
- A policy's `file` must exist in this folder and be listed in `files.json`, or
  the brain fails to load.
- `manifest.json` is copied unchanged from upstream; editing it locally would
  make the app disagree with the published model card.

## Side Effects
- None at rest. The app fetches these files over HTTP when an exercise declares
  a `brain`, and `onnxruntime-web` loads them into WASM memory.

## Verification
- Run: `npm test`
