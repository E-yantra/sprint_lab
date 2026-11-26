---
title: Reach for the Red Block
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

Session 3 taught the bot *where its hand is*. Now it must choose angles that
put the hand somewhere — **inverse kinematics**, the math behind every
reaching robot. No calculus today: the starter solves it the way you would,
by trial and improvement.

## Run it

1. Read `solve_ik`: it nudges each joint up and down, keeps whatever brings
   the palm closer to a hover above the red block, and searches finer when
   a joint stops helping. `palm_position` is session 3's forward math,
   reused as a *scoring function*.
2. Press **▶ Run**. The arm swings over the red block and holds there:
   ```
   [INFO] [0.512000000] [reacher]: hovering above the red block: palm 0.230, -0.120, 0.135 (missed by 0.3 cm)
   [INFO] [0.512000000] [reacher]:   shoulder_pan = 27.4 deg
   [INFO] [0.512000000] [reacher]:   shoulder_lift = -18.9 deg
   ...
   ```
3. Press **Restart**, move a slider far away, and run again: it reaches
   from wherever the arm now is. That is the point — the solver does not
   care where it starts.

## How it works

- **Forward** kinematics maps angles → position. **Inverse** kinematics
  maps position → angles. There is no formula for this arm, so the node
  *searches*: try a change, keep it if the error shrinks.
- The error is one number: the straight-line distance from the palm to the
  hover point (the block's centre, `HOVER` metres up). Everything the
  solver does serves that one number.
- Each joint is clamped to its **limits** from the datasheet — the solver
  must respect the body it lives in.
- Four joints aim a three-dimensional point, so many angle sets work; the
  solver finds *one* of them. Real solvers add preferences (shortest move,
  avoid the table) to pick among them.
- The result goes to the arm as a `JointTrajectory` with
  `time_from_start = 3` seconds — the controller does the smooth swing.

## Try this

1. Change `HOVER` to `0.20` and run again: the arm hovers higher. Set it
   to `0.02` — the solver happily aims *through* the table; the arm stops
   at the wood. A solver knows angles, not consequences.
2. In the terminal, send the gripper command to grab the block it hovers
   over:
   ```
   ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand "{command: {name: [gripper], position: [0.0]}}"
   ```
   Then `position: [1.0]`... with the palm still `HOVER` above the block,
   the jaws are not around it yet. Getting *down* to the block is your
   next move.
3. Add a second trajectory point: first a waypoint *above* the start pose
   (palm raised), then the hover — so the arm lifts before it reaches.
   `points` is a list; give each point its own `time_from_start`.
4. Change the subscription to `/sim/green_cube/pose` and run: the solver
   reaches for a different block with no other change. That is what
   "computing a reach" buys you over hand-choreography.

> The bot can now reach. Next session it learns to *talk* while it does —
> nodes, topics and the arm's own chatter.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
