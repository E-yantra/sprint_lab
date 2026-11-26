# LeRobot SO-101 05: The Chatterbox

## Overview
Exercise starter for the SO-101 arm series, and the first ROS 2 node in the
sequence. The node logs the shoulder angle twice a second and sends the arm to
the next pose every 3 seconds, cycling through two hard-coded poses.

## Interface
- `Chatterbox` — node `chatterbox`; `on_joint_states`, `log_shoulder`, `next_pose` `[main.py:Chatterbox]`
- `main()` — spins the node `[main.py:main]`
- Given constants: `ARM_JOINTS` (5 joints), `POSES` (two 5-element pose lists) `[main.py:POSES]`
- Data assets (not source): `exercise.md`

## Invariants
- `POSES` entries are indexed modulo `len(POSES)`, so the node cycles rather than running off the end `[main.py:next_pose]`
- `log_shoulder` only logs once `shoulder_lift` is present in the received joint dict `[main.py:log_shoulder]`
- Every published trajectory uses `ARM_JOINTS` order and a single point with `time_from_start` of 2 s `[main.py:next_pose]`
- The shoulder log timer runs at 0.5 s and the pose timer at 3.0 s `[main.py:Chatterbox]`

## Side Effects
- Subscribes to `/joint_states` (`sensor_msgs/JointState`) `[main.py:Chatterbox]`
- Publishes `trajectory_msgs/JointTrajectory` on `/arm_controller/joint_trajectory` `[main.py:Chatterbox]`
- Logs the shoulder angle and the index of each pose sent `[main.py:log_shoulder]`
- Initialises and shuts down the ROS 2 context `[main.py:main]`

## Verification
- Run: `npm test` (repo-level vitest suite; this directory is a Python exercise starter with no local test runner)
