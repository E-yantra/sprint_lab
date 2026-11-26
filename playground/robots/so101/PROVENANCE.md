# SO-101 model provenance

Vendored from [google-deepmind/mujoco_menagerie](https://github.com/google-deepmind/mujoco_menagerie)
`robotstudio_so101/` at commit `0059d4335f8156206f63a35662313385f7ad6d74`
(Apache 2.0, see `LICENSE`). Menagerie derived it from TheRobotStudio's
`so101_new_calib.xml` and added primitive collision geoms and tuned gripper
contacts (see `README.md`, `CHANGELOG.md`).

Copied unchanged: `so101.xml`, `scene.xml`, `scene_box.xml`, `assets/*.stl`.
Not copied: `so101.png`.

Joint names match the hardware twin in `mhs-servo-driver`: shoulder_pan,
shoulder_lift, elbow_flex, wrist_flex, wrist_roll, gripper. Joint zero is the
middle of each joint's range ("new calibration").

To update: re-run the vendoring commands in
`docs/superpowers/plans/2026-10-13-part1-browser-sim.md` (Task 1, Step 3)
with a newer commit and re-run `npm test`.
