---
title: First Toy in the Box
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
  inset: wrist_cam
python:
  starter: main.py
---

## Goal

The first real tidy. A tidy is not one command — it is a *sequence* with
feedback: reach, grip, lift, carry, release. ROS 2 wraps sequences in
**actions**: goals you can watch, cancel, and that report how they are
going. Today: wave the arm with an action, drive the gripper with another,
then combine them into the bot's first pickup.

## Run it

1. Press **▶ Run**. The arm waves: one `FollowJointTrajectory` goal with
   four points.
   - Twice a second the terminal logs the wrist's tracking error (the
     feedback).
   - At the end it logs the result: `status 4 (SUCCEEDED)`. The other
     endings are 5 (CANCELED) and 6 (ABORTED), from
     `action_msgs/msg/GoalStatus`.
2. When the wave ends, the node opens the gripper, then closes it, with
   two `ParallelGripperCommand` goals. Each logs whether the gripper
   reached its target or stalled.

   You should see lines like these (times and errors vary):
   ```
   [INFO] [3.230000000] [waver]: Wave accepted
   [INFO] [3.690000000] [waver]: wrist_flex tracking error: -0.003 rad
   [INFO] [7.830000000] [waver]: Wave finished: status 4 (SUCCEEDED), error_code 0
   [INFO] [8.160000000] [waver]: Gripper opened: reached_goal=True, stalled=False
   [INFO] [8.500000000] [waver]: Gripper closed: reached_goal=True, stalled=False
   ```

## How it works

- `ActionClient(node, FollowJointTrajectory, '/arm_controller/follow_joint_trajectory')`
  talks to the arm's controller.
- `send_goal_async(goal, feedback_callback=...)` sends the goal and returns
  a future for its *goal handle*. `handle.get_result_async()` returns a
  future for the result.
- Feedback arrives 20 times a second. Each message has the desired and
  actual points, and the error between them.
- The gripper action ends with `reached_goal` (it got there) or `stalled`
  (it is squeezing something and cannot move) — that is how the bot will
  *know* it is holding a block.

## Try this

1. While it runs, type these in the terminal:
   ```
   ros2 action list -t
   ros2 action info /arm_controller/follow_joint_trajectory
   ```
2. Cancel the wave.
   - In `on_goal_response`, keep the handle: `self.wave_handle = handle`.
   - Add a 2-second timer that calls `self.wave_handle.cancel_goal_async()`.
   - The result now arrives with status 5 (CANCELED), and the arm holds
     its position.
3. **Pick up the red block.** It sits at about `x = 0.23`, `y = -0.12` —
   the front-left of the row.
   1. Find a pose above it with the sliders first, and note the angles.
      The sliders show degrees, but goals take radians: convert with
      `math.radians(...)`.
   2. Open the gripper (`position: [1.0]`), move above the block, lower,
      and close (`position: [0.0]`).
   3. Closing on the block ends with `stalled=True` — your bot is holding
      its first toy.
4. Send goals from the terminal. `--feedback` prints each feedback
   message as it arrives:
   ```
   ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory "{trajectory: {joint_names: [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll], points: [{positions: [0.5, 0, 0, 0, 0], time_from_start: {sec: 2}}]}}" --feedback
   ```
   The gripper controller sends no feedback, here as on the real arm: its
   goal prints only the result.
   ```
   ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand "{command: {name: [gripper], position: [1.0]}}"
   ```

> One block down, three to go. Session 8 is bedtime — the bot tidies the
> rest on its own.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
