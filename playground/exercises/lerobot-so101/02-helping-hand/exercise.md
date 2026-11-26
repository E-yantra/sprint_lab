---
title: Helping Hand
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

The bot's motors work, but it has no plan — today **you** are its hands. Your
shift: tidy the red block into the green box, hands on the keyboard, against
the clock.

Along the way you will learn the one thing every robot pilot learns fast:
you do not move the *gripper*, you move *joints* — and the gripper goes
where the joints take it.

## The controls

The pad under the Joints panel drives each joint from the keyboard — the
keys are shown next to each slider:

| Keys | Joint |
|---|---|
| Q / A | Base (pan) — turn left / right |
| W / S | Shoulder (lift) — reach up / down |
| E / D | Elbow |
| R / F | Wrist (flex) |
| T / G | Wrist (roll) |
| Y / H | Gripper — open / close |

Hold a key and the joint moves; release and it stops. Click a joint's
on-screen buttons if you prefer the mouse.

## Your shift

1. **Hover.** Drive the gripper until it hangs directly above the red
   block, about a finger's width up. Harder than it sounds: two joints
   move the gripper at once, and the last one you touched undoes the
   one before it.
2. **Grip.** Open the gripper, lower onto the block, close it. Did the
   block come up with the gripper, or did the gripper push the block
   along the desk?
3. **Carry.** Bring the block over the green box and drop it. Watch the
   wrist camera in the corner — from the bot's point of view, "over the
   box" is a guess about a place the camera can't see.
4. **Time trial.** Press **Restart** and tidy the red block again, faster.
   Then the yellow one. You will get quicker — but you will never be as
   quick as a robot that plans, which is what your bot becomes in the
   coming sessions.

## Why this is hard (and why that matters)

- Six keys fight each other: lifting the elbow swings the gripper sideways.
- The bot has no idea where its gripper is — you are its eyes and its
  sense of position. Session 3 gives it the second one.
- Every new block means a new hand-choreography. A robot that could
  *compute* the move would need no choreography at all.

> Press **Restart** whenever the desk gets messy: the blocks line up again
> and the arm returns to its rest pose.

## Stretch goal

Tidy the blue block without touching the red, green or yellow one. If you
nudge one, own it like an engineer: say what you would change, then press
Restart and prove it.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
