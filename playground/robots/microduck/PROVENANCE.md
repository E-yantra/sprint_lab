# Microduck model

- Source: [pollen-robotics/microduck_rl](https://github.com/pollen-robotics/microduck_rl), branch `main`,
  commit `1e79c29c97d8b38aee9eefde77a545860ba7658e` (2026-08-25), folder `src/mjlab_microduck/robot/microduck/`.
- Copied as is, with one change (below). Added here: this file, `LICENSE` (the repository's Apache-2.0 text) and
  `assets/.indexignore` (files the app does not download).
- The exercises use `scene.xml`, which includes `robot_allcollisions.xml` (on `develop` the same model is named
  `robot_groundcontact.xml`). No XML sets a timestep; each exercise's wrapper scene sets 0.005 s, as training does.

## Our change

- `robot_allcollisions.xml`, camera `head_camera`: `quat="0 0 -1 0"` changed to `quat="0.707107 0 0 -0.707107"`.
  Upstream the camera looks backwards into the head (its view is the inside of the lens and the electronics behind it)
  and is rolled 90°; corrected, it looks forward out of the lens with the image upright. Measured in the STAND pose:
  the camera sits at the lens centre; upstream it looks along -x (the duck faces +x) with world +y as up. The same line
  is on microduck_rl `develop`. Drop this change once Pollen fixes it upstream.

## Licenses

- XML, JSON configs, `.part` metadata and `add_backlash.py`: Apache-2.0 (`LICENSE`), Copyright Pollen Robotics.
- **STL meshes (`assets/*.stl`): CC BY-NC-SA 4.0** — <https://creativecommons.org/licenses/by-nc-sa/4.0/>.
  microduck_rl's `develop` branch states this in `LICENSE-MODELS.md`; `main`'s README says "Hardware design files
  are licensed under Creative Commons BY-SA-NC". Credit: Pollen Robotics. Non-commercial use only: commercial use
  of the simulator with these meshes needs Pollen's permission or other meshes. Adaptations must keep the license.
