# docs

## Overview
Author-facing documentation for the simulator. `writing-exercises.md` is the
full guide to writing an exercise (front matter, scenes, ROS 2, Python,
testing, publishing); `ros-interfaces.yaml` lists the ROS 2 interface packages
the app ships; `templates/` holds the copy-and-edit exercise skeleton.
`designs/` holds the design specifications, indexed by `designs/SITEMAP.md`.
`superpowers/plans/` holds the implementation plans and is not part of the
published site.

## Subdirectories & Boundaries
- [designs](./designs/SITEMAP.md) — design specifications, one per feature or
  subsystem, with status and the contracts each governs.
- [templates](./templates/README.md) — exercise skeletons authors copy.
- `superpowers/plans/` — implementation plans for each build phase. Historical
  records; their checkboxes are not maintained.

## Invariants
- `writing-exercises.md` is the single source of truth for the `exercise.md`
  front matter keys; the template in `templates/so101-exercise/exercise.md`
  must stay consistent with it.
- `ros-interfaces.yaml` must list the same packages that
  `scripts/fetch-ros-interfaces.mjs` vendors into `vendor/ros-interfaces/`.
- Every design in `designs/` must appear in `designs/SITEMAP.md` with its status
  and the contracts it governs.

## Side Effects
- None. Nothing under `docs/` is served by the app or read at build time.
