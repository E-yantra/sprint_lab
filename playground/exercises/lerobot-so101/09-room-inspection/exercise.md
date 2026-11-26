---
title: Room Inspection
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
---

## Goal

Morning. Time to inspect the room — and everything your bot learned while
tidying it. No new code today: run the final challenge, check each skill
off, and meet the real LeRobot stack you can take home.

## The final challenge

**Bedtime cleanup, for real.** All four blocks into the box, one program,
no sliders. You have every piece:

| Piece | Where you met it |
|---|---|
| Where the palm and blocks are | 03 — `/joint_states`, `/sim/<colour>_cube/pose` |
| Angles that reach a point | 04 — `solve_ik` |
| Grip, lift, release with feedback | 06 — the two action clients |
| Reset between attempts | 07 — `/sim/reset` |
| Tune it live | 08 — parameters |

1. Plan on paper first: the sequence per block, and what each step needs
   to know.
2. Build it up one block at a time — red first, then generalise to a loop
   over the four colours.
3. Time it. Then press **Restart** and beat that time.

## Check yourself

Can you answer these without looking back? If not, that session is your
revision list.

1. Why did moving one slider in session 2 move the gripper somewhere you
   did not expect?
2. What does `palm_position` compute, and what does it take as input?
3. Why does the IK solver need the joint limits?
4. What arrives on `/joint_states`, and how often?
5. An action has three endings. Name them and give a status number.
6. When does a robot need a *service* instead of a *topic*?
7. What breaks if you set a parameter to `1` instead of `1.0`?
8. Your gripper closes on nothing and logs `stalled=False`. What does
   that tell you?

## Where this goes next: the real LeRobot

This playground runs the same ideas as [LeRobot](https://huggingface.co/lerobot),
Hugging Face's open library for real robots — the same joint names, the
same control ideas, real hardware instead of a browser.

- **The desk you have been using** is the community's
  [so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
  scene (Apache-2.0) — the same setup LeRobot tutorials use, with the
  blocks spread in a row for class.
- **The arm** is the [SO-101](https://github.com/TheRobotStudio/SO-ARM100),
  a ~₹15k 3D-printed arm you can build. LeRobot has full build guides,
  and the e-Yantra lab has one you can drive from the same ROS 2 ideas.
- **Beyond hand-written code**: LeRobot's headline feature is *imitation
  learning* — instead of writing the cleanup, you *show* it once by
  moving the arm, and a neural network learns the whole policy. That is
  the bridge from this course to modern physical AI.

> Your bot knows its joints, its position, how to reach, how to talk, how
> to answer, and how to be tuned. The room is tidy. Well done.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
