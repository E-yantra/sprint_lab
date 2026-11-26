# ROS 2 Controllers

## Overview

The controllers that a real ROS 2 robot would load from `ros2_control`, reimplemented against the
simulator's `Sim` and `Graph`. They are attached by `src/ros/sim-ros.ts` according to the exercise's
`ros.controllers` manifest entry, and they publish the same topics and serve the same actions that
`ros2_control` nodes do, so student code written for a real robot runs unchanged.

| File | Node | Role |
| --- | --- | --- |
| `joint-state-broadcaster.ts` | `joint_state_broadcaster` | Publishes `/joint_states` at 50 Hz |
| `sim-services.ts` | `simulator` | Publishes `/clock`, serves `/sim/reset`, publishes `/sim/<body>/pose` |
| `joint-trajectory.ts` | per-controller | `FollowJointTrajectory` action + `~/joint_trajectory` topic |
| `parallel-gripper.ts` | per-controller | `ParallelGripperCommand` action |
| `spline.ts` | — | Waypoint interpolation shared by the trajectory controller |

## Interface

### Joint state broadcaster (`joint-state-broadcaster.ts`)

- `JointStateBroadcaster` — constructor takes the `Graph` and `Sim`; `tick()` publishes `/joint_states`.
- Reads `use_sim_time` as a read-only parameter.

### Simulator services (`sim-services.ts`)

- `SimServices` — `tick()` publishes `/clock` and the `/sim/<body>/pose` topics; serves `/sim/reset`
  (`std_srvs/srv/Trigger`).
- Pose topics are published at 30 Hz.

### Trajectory controller (`joint-trajectory.ts`)

- `TrajectoryError`, `PREEMPTED` — error codes returned in the action result.
- `TrajectoryControllerConfig` — joint names, tolerances, goal time tolerance.
- `servoFor(sim, joint)` — resolves a joint name to its servo actuator.
- `JointTrajectoryController` — serves `~/follow_joint_trajectory` and subscribes `~/joint_trajectory`.

### Gripper controller (`parallel-gripper.ts`)

- `GripperControllerConfig`, `ParallelGripperController` — serves `~/gripper_cmd`
  (`control_msgs/action/ParallelGripperCommand`) with `allow_stalling` true.

### Splines (`spline.ts`)

- `Waypoint`, `Sample`.
- `sampleSegment(a, b, t)` — linear, cubic or quintic interpolation between two waypoints.
- `sampleTrajectory(start, points, t)` — samples a whole trajectory at time `t`.

## Invariants

- `[joint-trajectory.ts:JointTrajectoryController]` rejects goals with non-finite positions, unknown joint names,
  or non-monotonic times; a NaN would make the arm limp, which is stricter than `ros2_controllers`.
- `[joint-trajectory.ts:TrajectoryError]` reports `PREEMPTED` when a new goal replaces a running one.
- `[joint-state-broadcaster.ts:JointStateBroadcaster]` publishes every joint in the scene, in scene order, at a
  fixed 50 Hz regardless of the physics timestep.
- `[sim-services.ts:SimServices]` publishes `/clock` from the sim's own time, so `use_sim_time` consumers stay in
  step with the physics.
- `[parallel-gripper.ts:ParallelGripperController]` publishes no feedback, matching the Lyrical gripper controller.
- `[spline.ts:sampleTrajectory]` clamps to the first and last waypoint outside the trajectory's time range.

## Side Effects

- `[joint-trajectory.ts:JointTrajectoryController]` writes actuator targets into the `Sim` every tick.
- `[sim-services.ts:SimServices]` calls the reset hook supplied by `attachSimRos`, which resets the simulation.
- `[joint-state-broadcaster.ts:JointStateBroadcaster]` and `[sim-services.ts:SimServices]` create nodes, publishers
  and services on the shared `Graph`; disposing the controller removes them.
- `[joint-trajectory.ts:JointTrajectoryController]` and `[parallel-gripper.ts:ParallelGripperController]` register
  action servers that keep up to `KEEP_ENDED` ended goals.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
