# LeRobot SO-101 08: Bedtime Cleanup

## Overview
Exercise starter for the SO-101 arm series. Parameters and timers: a wave whose
speed and amplitude can be changed while the node runs. A 0.1 s timer advances a
phase and publishes a single-point `JointTrajectory` that swings `wrist_flex`
around the rest pose.

## Interface
- `ParamWaver` — node `param_waver`; `check_parameters`, `tick` `[main.py:ParamWaver]`
- `ParamWaver.check_parameters(params)` -> `SetParametersResult` `[main.py:check_parameters]`
- `ParamWaver.tick()` — advances the phase and publishes one trajectory point `[main.py:tick]`
- `main()` — spins the node `[main.py:main]`
- Given constants: `ARM_JOINTS`, `REST = [0.0, -0.4, 0.6, 0.0, -1.57]`, `PERIOD = 0.1` `[main.py:REST]`
- Declared parameters: `wave_hz` (default 0.5) and `amplitude` (default 0.6) `[main.py:ParamWaver]`
- Data assets (not source): `exercise.md`

## Invariants
- `wave_hz` must be between 0.05 and 2.0; otherwise `check_parameters` returns `successful=False` with that reason `[main.py:check_parameters]`
- `amplitude` is bounded by ROS 2 itself through a `FloatingPointRange` of 0.0 to 1.2, so no callback is needed for it `[main.py:ParamWaver]`
- The phase advances by `2 * pi * hz * PERIOD` each tick `[main.py:tick]`
- Only index 3 (`wrist_flex`) of the rest pose is overwritten, with `amplitude * sin(phase)` `[main.py:tick]`
- Every published point uses `time_from_start` of 200 ms `[main.py:tick]`

## Side Effects
- Declares parameters `wave_hz` and `amplitude` on the node `[main.py:ParamWaver]`
- Registers an on-set-parameters callback `[main.py:ParamWaver]`
- Publishes `trajectory_msgs/JointTrajectory` on `/arm_controller/joint_trajectory` `[main.py:ParamWaver]`
- Runs a 0.1 s timer `[main.py:ParamWaver]`
- Initialises and shuts down the ROS 2 context `[main.py:main]`

## Verification
- Run: `npm test` (repo-level vitest suite; this directory is a Python exercise starter with no local test runner)
