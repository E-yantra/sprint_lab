# SO-101 Exercise Template

## Overview
A copy-and-edit skeleton for a new LeRobot SO-101 exercise. Copy this folder to
`playground/exercises/lerobot-so101/<NN-your-exercise>/` and edit the three files.
It is not listed by the Explorer: `scripts/build-index.mjs` only indexes folders
under `playground/exercises/`, so nothing here ships to participants.

## Interface
- `[main.py:TemplateNode]` — the starter node: subscribes to `/joint_states`
  (`sensor_msgs/msg/JointState`) and creates a 1.0 s timer that calls `report`.
- `[main.py:TemplateNode.on_joint_states]` — stores the latest `JointState` in
  `self.latest`.
- `[main.py:TemplateNode.report]` — reads `elbow_flex` out of
  `self.latest.position` by name and logs it; the `TODO` marks where the
  participant's code goes.
- `[main.py:main]` — `rclpy.init()`, spin, then `destroy_node()` and
  `rclpy.try_shutdown()` in a `finally`; catches `KeyboardInterrupt` and
  `ExternalShutdownException`.
- `exercise.md` — front matter keys used by the template: `title`, `scene`,
  `files` (mounts `so101.xml`, `so101_tabletop.xml`, `textures/wood.png` and the
  `assets/` folder from `playground/robots/`), `controls` (`pad: joints`,
  `units: deg`, joint `labels`), `initial` (start pose), `camera`
  (`position`/`target` in MuJoCo world coordinates) and `python.starter`.
- `scene.xml` — the MJCF scene the front matter's `scene:` key names.

## Invariants
- `exercise.md` must keep the five `files:` lines that mount the shared SO-101
  and its tabletop; the paths are relative to the exercise folder.
- `python.starter` must name a file that exists in the same folder (`main.py`
  here), or the exercise is reported as broken when opened.
- The starter uses timers rather than a `sleep()` loop, because timers run on
  simulation time both here and on the real robot.
- `initial` values are in the unit named by `controls.units` (`deg` here).

## Side Effects
- `main.py` publishes nothing; it only subscribes to `/joint_states` and writes
  to the node's log.
- Copying the folder into `playground/exercises/lerobot-so101/` makes
  `npm run index` add it to `playground/exercises/index.json`, which is what the
  Explorer reads.

## Verification
- Run: `npm test`
