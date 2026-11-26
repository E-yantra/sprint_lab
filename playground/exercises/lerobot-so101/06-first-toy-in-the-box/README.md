# LeRobot SO-101 06: First Toy In The Box

## Overview
Exercise starter for the SO-101 arm series. Actions: wave the arm with
`FollowJointTrajectory`, then open and close the gripper with
`ParallelGripperCommand`. The node chains the goals through async callbacks and
reports tracking error from action feedback.

## Interface
- `point(positions, seconds)` -> a `JointTrajectoryPoint` reached `seconds` after the goal starts `[main.py:point]`
- `WAVE` — four pre-built trajectory points forming the wave `[main.py:WAVE]`
- `Waver` — node `waver`; `wave`, `on_goal_response`, `on_feedback`, `on_wave_done`, `move_gripper` `[main.py:Waver]`
- `Waver.move_gripper(position, done_word, then=None)` — sends the gripper to `position` rad, then calls `then` `[main.py:move_gripper]`
- `main()` — starts the wave, then spins `[main.py:main]`
- Given constants: `ARM_JOINTS` (5 joints) `[main.py:ARM_JOINTS]`
- Data assets (not source): `exercise.md`

## Invariants
- `WAVE` points are timed at 1.5, 2.5, 3.5 and 4.5 s, alternating `wrist_flex` between -0.6 and 0.6 rad `[main.py:WAVE]`
- `point` splits `seconds` into `sec` and `nanosec` (`seconds % 1 * 1e9`) `[main.py:point]`
- The gripper position convention is 1.0 rad open and 0.0 rad closed `[main.py:move_gripper]`
- A rejected wave goal logs an error and returns without moving the gripper `[main.py:on_goal_response]`
- Feedback is logged every 10th message, since feedback arrives 20 times a second `[main.py:on_feedback]`
- The gripper opens first and closes only after the open result arrives, via the `then` callback `[main.py:on_wave_done]`

## Side Effects
- Action client on `/arm_controller/follow_joint_trajectory` (`FollowJointTrajectory`) `[main.py:Waver]`
- Action client on `/gripper_controller/gripper_cmd` (`ParallelGripperCommand`) `[main.py:Waver]`
- Logs wave acceptance, wrist tracking error, final goal status and error code, and gripper `reached_goal`/`stalled` `[main.py:on_wave_done]`
- Initialises and shuts down the ROS 2 context `[main.py:main]`

## Verification
- Run: `npm test` (repo-level vitest suite; this directory is a Python exercise starter with no local test runner)
