# The Robot Studio SO101 Description (MJCF)

> [!IMPORTANT]
> Requires MuJoCo 3.1.3 or later.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for a full history of changes.

## Overview

This package contains a robot description (MJCF) of the [The Robot Studio SO101 robot](https://github.com/TheRobotStudio/SO-ARM100/tree/main/Simulation/SO101) developed by [I2
RT Robotics]. It is derived from the [publicly available
MJCF](https://github.com/TheRobotStudio/SO-ARM100/blob/608122e9ac330a753735f2e18aee73338e9ac407/Simulation/SO101/so101_new_calib.xml#L1).

<p float="left">
  <img src="so101.png" width="400">
</p>

## MJCF derivation steps

1. Copied `so101_new_calib.xml` (commit SHA aec17bbc256d1a7342d53aaa4950595d4c30b40d).
2. Rounded floats and reformatted the XML for readability.
3. Switched to implicitfast.
4. Use default `forcerange` for actuators rather than 3.35 N/m.
5. Added primitive collision geometries for the gripper and arm.
6. Add default collision solver parameters for the gripper that work well for manipulation.
7. Add a camera mount.

## License

This model is released under the [Apache License 2.0](LICENSE).

## Interface
- `so101.xml` — the robot description: six `position` actuators named
  `shoulder_pan`, `shoulder_lift`, `elbow_flex`, `wrist_flex`, `wrist_roll` and
  `gripper`, each with a `ctrlrange` in radians, plus a fixed `wrist_cam`.
- `scene.xml` — `so101.xml` on a checkered ground plane with a directional
  light; the default scene for the SO-101 exercises.
- `scene_box.xml` — the same scene with a box for manipulation tasks.
- `assets/` — 39 `.stl` meshes, published gzipped by `npm run index` and listed
  in `assets/files.json`.
- `CHANGELOG.md`, `PROVENANCE.md`, `LICENSE` — upstream history, vendoring
  record and license.

## Invariants
- Joint names must stay `shoulder_pan`, `shoulder_lift`, `elbow_flex`,
  `wrist_flex`, `wrist_roll`, `gripper`: the exercises' `initial`, `controls`
  and Python starters address joints by these names.
- Joint zero is the middle of each joint's range ("new calibration"); changing
  it would invalidate every exercise's `initial` pose.
- `so101.xml` sets `<compiler angle="radian"/>`, so a scene that includes it is
  in radians; a scene without it reads degrees unless it adds that line.
- The files are copied unchanged from MuJoCo Menagerie; local edits belong in
  `PROVENANCE.md` and must be re-applied when the vendoring commit moves.

## Side Effects
- None. The app fetches these files over HTTP when an exercise's `files:` entry
  mounts them.

## Verification
- Run: `npm test`
