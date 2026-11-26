# Render

## Overview

The three.js side of the app: it draws the MuJoCo scene, MuJoCo's own visual overlays, the grid, camera
insets, and an exercise's optional "presentation" look. Nothing here steps physics; every frame it copies
state out of `MjData` and draws it.

| File | Role |
| --- | --- |
| `viewer.ts` | `Viewer`: renderer, camera, orbit/follow/camera views, inset, resize |
| `geoms.ts` | `GeomMirror`: the robot's own geoms as three.js meshes |
| `overlay.ts` | `Overlay`: MuJoCo's decor geoms, lines and labels |
| `cameras.ts` | `MjCameras`: the scene's MuJoCo cameras and the inset rectangle |
| `grid.ts` | `gridLines(settings, z)`: the floor grid |
| `presentation.ts` | Loading and attaching an exercise's presentation look |

## Interface

### Viewer (`viewer.ts`)

- `CameraSpec`, `hasWebGL()`, `defaultCamera(center, extent)`.
- `Viewer` — `setGrid`, `setMirror`, `setOverlay`, `setCameras`, `setCamera`, `setView`, `view`, `setInset`,
  `inset`, `insetRect`, `follow`, `resize`, `useWindow`, `render`, `dispose`.

### Geoms (`geoms.ts`)

- `mjMatToQuaternion`, `geomColor`, `meshGeometry`, `geomGeometry`, `hullGeometry`.
- `GeomMirror` — `setCollision`, `setHulls`, `tint`, `meshCount`, `setBackFaces`, `setSeeThrough`, `sync`,
  `dispose`.

### Overlay (`overlay.ts`)

- `DECOR_LAYERS`, `OverlayLayer`, `LABEL_KINDS`, `LabelKind`.
- `Overlay` — `setLayers`, `setLabels`, `active`, `islandColors`, `labels`, `drawn`, `holdsMemory`, `linePoints`,
  `sync`, `dispose`.

### Cameras (`cameras.ts`)

- `MjCameras` — `count`, `get`, `aspect`, `sync`.
- `Rect`, `insetRect(...)`.

### Grid (`grid.ts`)

- `gridLines(settings, z)` — line segments for the manifest's grid.

### Presentation (`presentation.ts`)

- `Placement`, `PresentationSpec`, `LookTarget`.
- `buildPresentation`, `attachPresentation`, `loadPresentation`.

## Invariants

- `[overlay.ts:Overlay]` allocates MuJoCo memory (`MjvOption`, `MjvScene`) only while a layer or label is on, and
  releases it when none is; the 512 MB HolA scenes need the heap in one piece.
- `[overlay.ts:Overlay.sync]` is a cheap no-op while no layer is on, so it can be called every frame.
- `[overlay.ts:DECOR_ROOM]` reserves room for decor geoms beyond the model's own geom count.
- `[overlay.ts:Overlay]` asks MuJoCo for every category and keeps only decor geoms, because body frames and
  inertia boxes are emitted only when the bodies' own geoms are requested too.
- `[overlay.ts:Overlay]` runs one extra `mjv_addGeoms` pass per additional frame kind, since MuJoCo shows one
  frame kind at a time.
- `[geoms.ts:GeomMirror]` reads `mat_texuniform` through a per-material accessor, because the bool-array getter
  throws in `@mujoco/mujoco` 3.14.
- `[geoms.ts:MAX_VISIBLE_GROUP]` hides geoms in groups above 2 unless the exercise asks for them.
- `[viewer.ts:hasWebGL]` must be checked before constructing a `Viewer`; `src/main.ts` shows a banner and stops
  booting when WebGL is unavailable.
- `[cameras.ts:insetRect]` keeps the inset inside the view and below `MAX_WIDTH`.

## Side Effects

- `[viewer.ts:Viewer]` creates a WebGL context and a render loop target; `dispose` releases them.
- `[viewer.ts:Viewer.useWindow]` re-parents rendering to another window when the 3D view is popped out.
- `[geoms.ts:GeomMirror.sync]` copies `MjData` into three.js buffers every frame; it never writes to the sim.
- `[overlay.ts:Overlay.dispose]` frees the MuJoCo objects, geometries, materials and label textures it allocated.
- `[presentation.ts:loadPresentation]` fetches the presentation asset and returns a promise; `attachPresentation`
  returns a detach function the caller must invoke before showing another look.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
