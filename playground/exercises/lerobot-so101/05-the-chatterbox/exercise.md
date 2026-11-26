---
title: The Chatterbox
scene: scene.xml
files:
  scene.xml: scene.xml
  so101.xml: ../../../robots/so101/so101.xml
  so101_tabletop.xml: ../../../robots/tabletop/so101_tabletop.xml
  textures/wood.png: ../../../robots/tabletop/textures/wood.png
  assets/: ../../../robots/so101/assets/
controls:
  pad: joints
  units: deg
  labels:
    shoulder_pan: Base (pan)
    shoulder_lift: Shoulder (lift)
    elbow_flex: Elbow
    wrist_flex: Wrist (flex)
    wrist_roll: Wrist (roll)
    gripper: Gripper
initial:
  shoulder_lift: -30
  elbow_flex: 45
  wrist_roll: -90
camera:
  position: [1.1, -1.1, 0.7]
  target: [0.2, 0, -0.2]
python:
  starter: main.py
---

## Goal

Your bot never stops talking. It broadcasts its joint angles fifty times a
second, and it obeys anyone who publishes a pose on the right topic. That
is ROS 2: **nodes** that talk through **topics**. Today you write your
first node — one that reads the arm's joints and moves the arm.

## Run it

1. Open **main.py** and read it. One node, one subscription, one publisher
   and two timers.
2. Press **▶ Run**.
   - Every 3 seconds the arm moves to the next pose.
   - Twice a second the terminal logs the shoulder angle.

   You should see lines like these (times and angles vary):
   ```
   [INFO] [3.260000000] [chatterbox]: shoulder_lift = -0.523 rad
   [INFO] [5.760000000] [chatterbox]: Sent pose 0
   [INFO] [6.260000000] [chatterbox]: shoulder_lift = -0.517 rad
   ```
3. Press **■ Stop** to end the program.

## How it works

- A **node** is one program with one job. Yours is `chatterbox`.
- `create_subscription(JointState, '/joint_states', ...)` calls
  `on_joint_states` 50 times a second with all six joints.
- `create_publisher(JointTrajectory, '/arm_controller/joint_trajectory', 10)`
  sends trajectories to the arm's controller.
  - A trajectory names the five arm joints.
  - It lists the points to reach, each with a `time_from_start`.
- `create_timer(period, callback)` runs a callback on a schedule. Timers
  follow simulation time: press **Pause** and they pause too.
- `rclpy.spin(node)` runs the callbacks until you press Stop.

## Try this

1. While it runs, type these in the terminal:
   ```
   ros2 node list
   ros2 topic echo /joint_states --once
   ros2 topic hz /joint_states
   ```
2. Add a third pose to `POSES`. Positions are in radians, in the order of
   `ARM_JOINTS`. Try a pose that hovers over the green block.
3. Log the elbow angle too. Its joint name is `elbow_flex`.
4. Make the arm move faster: set `time_from_start` to `Duration(sec=1)`.
5. `ros2 interface show trajectory_msgs/msg/JointTrajectory` shows what
   your node publishes. Each entry of `points` is a `JointTrajectoryPoint`:
   `positions` is a list of `float64` (hence the decimal points), and
   `time_from_start` is a `builtin_interfaces/Duration` with `sec` and
   `nanosec`, the `Duration(sec=1)` of item 4.

> Write floats with a decimal point (`0.0`, not `0`). ROS 2 rejects whole
> numbers in float fields, here and on the real robot.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
