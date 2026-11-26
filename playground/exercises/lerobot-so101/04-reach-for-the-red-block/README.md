# LeRobot SO-101 04: Reach For The Red Block

## Overview
Exercise starter for the SO-101 arm series. Inverse kinematics by trial and
improvement: the node runs the session-3 forward kinematics backwards, nudging
each joint a little and keeping whatever brings the palm closer to a hover point
above the red block, then sends the winning angles to the arm as a trajectory.

The solver is a coordinate-descent search with per-joint step halving, bounded by
the datasheet joint limits.

## Interface
- `rotate(p, about, angle)` -> rotated point `[main.py:rotate]`
- `palm_position(angles)` -> `(x, y, z)` palm position in metres `[main.py:palm_position]`
- `error(angles, target)` -> Euclidean distance from the palm to `target`, in metres `[main.py:error]`
- `solve_ik(start, target, rounds=600)` -> `(angles, best_error)` `[main.py:solve_ik]`
- `Reacher` — node `reacher`; `on_joints`, `on_block`, `maybe_plan` `[main.py:Reacher]`
- `main()` — spins the node `[main.py:main]`
- Given constants: `ARM_JOINTS`, `LIMITS`, `J1`/`J2`/`J3`/`T0`/`PAN_X`, `HOVER = 0.12` `[main.py:LIMITS]`
- Data assets (not source): `exercise.md`

## Invariants
- `LIMITS` holds the per-joint limits in radians from the arm's datasheet: `shoulder_pan` 1.92, `shoulder_lift` 1.75, `elbow_flex` 1.69, `wrist_flex` 1.66 `[main.py:LIMITS]`
- `solve_ik` clamps every trial angle to `[-limit, limit]` `[main.py:solve_ik]`
- `solve_ik` halves a joint's step once neither direction improves, and stops when no joint improves and the largest step is below `1e-4` `[main.py:solve_ik]`
- The IK target is the block position raised by `HOVER` (0.12 m) `[main.py:HOVER]`
- `maybe_plan` runs at most once: `self.done` guards it `[main.py:maybe_plan]`
- `maybe_plan` waits until both joint states (at least 6 joints) and a block pose have arrived `[main.py:maybe_plan]`
- The published trajectory uses `ARM_JOINTS` order and a single point with `time_from_start` of 3 s `[main.py:maybe_plan]`

## Side Effects
- Subscribes to `/joint_states` (`sensor_msgs/JointState`) `[main.py:Reacher]`
- Subscribes to `/sim/red_cube/pose` (`geometry_msgs/PoseStamped`) `[main.py:Reacher]`
- Publishes `trajectory_msgs/JointTrajectory` on `/arm_controller/joint_trajectory` `[main.py:Reacher]`
- Logs the hover target, the miss distance in cm, and each solved joint angle in degrees `[main.py:maybe_plan]`
- Initialises and shuts down the ROS 2 context `[main.py:main]`

## Verification
- Run: `npm test` (repo-level vitest suite; this directory is a Python exercise starter with no local test runner)
