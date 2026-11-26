# Exercise

## Overview

Everything about an exercise as a data package: its manifest (front matter), its files, how it is fetched
from a URL or a dropped `.zip`/folder, and how its Markdown instructions are rendered safely.

An exercise is a directory containing `exercise.md` (YAML front matter plus a Markdown body), an MJCF scene,
meshes, and optional Python files. `parseExercise` validates the front matter into a `Manifest`;
`loadExerciseFromUrl`/`loadExerciseFromEntries` fetch the bytes; `exerciseFiles` decides which files the
Explorer shows and which are editable.

| File | Role |
| --- | --- |
| `manifest.ts` | Front-matter schema, parsing, validation against the compiled scene |
| `loader.ts` | URL and drop loading, progress reporting, unzipping |
| `files.ts` | Which files an exercise exposes, and their kind/read-only flag |
| `markdown.ts` | Safe Markdown rendering with asset resolution |
| `paths.ts` | Path normalisation for archive entries |
| `units.ts` | Degrees/radians conversion |

## Interface

### Manifest (`manifest.ts`)

- `Units` (`'deg' | 'rad'`), `ControlInput` (`'sliders' | 'boxes' | 'both'`).
- `PadSettings`, `Vec3`, `ControllerSpec`, `RosConfig`, `PythonConfig`, `CameraSettings`, `BrainConfig`,
  `GridSettings`, `Manifest`, `ParsedExercise`.
- `BRAIN_SLOTS` (`['walk', 'stand', 'sitstand', 'ground_pick']`).
- `ExerciseError` — thrown for invalid front matter or a scene/manifest mismatch.
- `bareSceneManifest(scene, title)` — a minimal manifest for a scene with no front matter.
- `parseExercise(text)` — parses and validates the front matter.
- `validateNames(parsed, scene)` — checks joint, actuator, body, camera and keyframe names against the scene.

### Loader (`loader.ts`)

- `FetchBytes`, `LoadedExercise`, `LoadProgress`, `OnProgress`, `LoadError`.
- `readWithProgress(res, onBytes)`, `httpFetchBytes(url, onBytes?)`.
- `DROPPED_EXERCISE_PATH` (`'exercises/opened/dropped/'`), `isValidExerciseId(id)`.
- `loadExerciseFromUrl(url, fetchBytes, onProgress)`.
- `normalizeEntries(raw)`, `DropOptions`, `loadExerciseFromEntries(entries, opts)`, `unzipEntries(zip)`.

### Files (`files.ts`)

- `FileKind` (`'instructions' | 'python' | 'text'`), `ExerciseFile`.
- `exerciseFiles(parsed, files, hasInstructions)` — the ordered file list for the Explorer.

### Markdown (`markdown.ts`)

- `ResolveAsset` — maps a relative asset path to a URL.
- `safeHref(href, resolve, allowBlob?)` — allows `http`, `https`, `mailto` and fragments; `blob:` only when
  `allowBlob` is set (images).
- `renderMarkdown(body, resolve)` — renders with raw HTML escaped.

### Paths and units

- `normalizePath(p)` — returns a normalised relative path or `null` for unsafe entries.
- `toRadians(value, units)`, `fromRadians(rad, units)`.

## Invariants

- `[manifest.ts:parseExercise]` throws `ExerciseError` with every problem joined into one message; it never
  returns a partially valid manifest.
- `[manifest.ts:RESERVED_NODES]` forbids exercise controllers named `simulator` or `joint_state_broadcaster`,
  because those nodes are created by the app itself.
- `[manifest.ts:validateNames]` must run against the compiled scene before the exercise is activated; a name
  mismatch aborts the switch and leaves the previous exercise running.
- `[manifest.ts:GRID_MAX_LINES]` caps the grid line count so a manifest cannot ask for an unbounded grid.
- `[loader.ts:isValidExerciseId]` accepts only ids matching `^[a-z0-9][a-z0-9_-]{0,63}(/[a-z0-9][a-z0-9_-]{0,63})?$`
  (one optional theme segment); `[ui/picker.ts:resolveExerciseId]` uses it to reject a `?exercise=` value that
  could escape the exercises directory.
- `[loader.ts:normalizeEntries]` normalises separators, drops directory entries and ignored files, and throws
  `LoadError` for a path that points outside the dropped folder; a single top-level folder is stripped.
- `[markdown.ts:renderMarkdown]` escapes raw HTML and blocks non-`http(s)`/`mailto` schemes; `blob:` URLs are
  allowed only for images (`safeHref` with `allowBlob`), because a dropped SVG opened as a page would run its
  script in the app's origin.
- `[units.ts:toRadians]`/`[units.ts:fromRadians]` are the only place degrees and radians are converted; the
  manifest's `controls.units` decides which the UI shows.

## Side Effects

- `[loader.ts:httpFetchBytes]` performs network requests and reports byte progress to the loading overlay.
- `[loader.ts:loadExerciseFromEntries]` creates object URLs for dropped assets via `makeObjectUrl`; the caller
  owns their lifetime.
- `[loader.ts:unzipEntries]` decompresses the archive in memory with `fflate`.
- `[manifest.ts:parseExercise]` parses YAML front matter with the `yaml` package.
- `[markdown.ts:renderMarkdown]` produces an HTML string; the caller assigns it to `innerHTML`, so the escaping
  above is the security boundary.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
