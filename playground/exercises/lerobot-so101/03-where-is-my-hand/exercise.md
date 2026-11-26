---
title: Where Is My Hand?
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

Yesterday you were the bot's sense of position. Today it gets its own:
**forward kinematics** — computing where the gripper is from the joint
angles. Every robot controller on earth runs this math hundreds of times a
second. Your bot will run it once a second, in Python, in a ROS 2 node.

## Run it

1. Open **main.py** and read `palm_position`: it rotates the elbow, wrist
   and palm about each joint pivot in turn — the same swing you felt with
   the keys in session 2, written as geometry.
2. Press **▶ Run**. Once a second the terminal logs where the palm is and
   how far it is from the red block:
   ```
   [INFO] [1.010000000] [hand_knower]: palm at x=0.262 y=-0.013 z=0.229, red block 0.214 m away
   ```
3. Drive a slider: the logged palm follows. The bot now knows where its
   hand is without looking.

## How it works

- The arm is a **chain**: the shoulder carries the elbow, the elbow carries
  the wrist, the wrist carries the palm. So you compute the palm by
  rotating the points beyond each joint about that joint's pivot:
  1. rotate the elbow, wrist and palm about the shoulder by the lift angle,
  2. rotate the wrist and palm about the *moved* elbow by the elbow angle,
  3. rotate the palm about the *moved* wrist by the wrist angle.
- The base (pan) joint is different: it spins the whole plane about a
  vertical axis, turning "in front of the arm" into left and right.
- **Wrist roll moves nothing here** — it spins the gripper about its own
  axis, like twirling a pen without moving your hand.
- `create_subscription(JointState, '/joint_states', ...)` delivers all six
  angles 50 times a second; `/sim/red_cube/pose` delivers the block's
  position 30 times a second. The node keeps the latest of each and
  reports on a 1-second timer.

## Try this

1. Type `30` into the **Base (pan)** box. Before pressing Enter, predict:
   does the palm's `y` go positive or negative? Check the log.
2. Type angles into the boxes to put the palm *directly above the red
   block* — the log should show `x ≈ 0.23`, `y ≈ -0.12`, and the distance
   shrinking to a few centimetres. (The palm sits a little above the
   block's middle when the gripper is around it.)
3. In the terminal, watch the raw truth the node reads:
   ```
   ros2 topic echo /joint_states --once
   ros2 topic echo /sim/red_cube/pose --once
   ```
4. Pick out only the part you need with `--field`:
   ```
   ros2 topic echo /sim/red_cube/pose --once --field pose.position
   ros2 topic echo /joint_states --once --field position
   ```
   The first prints just the block's `x`, `y` and `z`. The second prints
   just the joint angles, in radians, in the same order as the `name`
   field.
5. `ros2 interface show geometry_msgs/msg/PoseStamped` shows how the pose
   message is built: a `header` and a `pose`, each part expanded one step
   further in. Your node reads `msg.pose.position.x` by following the same
   path.
6. Press **Pause** — the log falls silent (timers follow simulation time),
   then resumes when you unpause.

## Stretch goal

Log the palm's *speed*: keep the previous palm position and print how far
the palm moved each second, in metres per second. Wave the arm and watch
it spike.

> Next session: knowing where the hand is, the bot can finally choose
> angles that *reach* — inverse kinematics.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
