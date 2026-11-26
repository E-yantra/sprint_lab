---
title: Meet Your Tidy-Bot
scene: scene.xml
files:
  scene.xml: scene.xml
  so101.xml: ../../../robots/so101/so101.xml
  so101_tabletop.xml: ../../../robots/tabletop/so101_tabletop.xml
  textures/wood.png: ../../../robots/tabletop/textures/wood.png
  assets/: ../../../robots/so101/assets/
controls:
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
---

## Goal

Your new teammate just rolled in: **SO-101**, a tidying robot. Its desk is a
mess — four toy blocks (red, green, blue, yellow) lined up in front of it and
an empty green toy box to the right. By bedtime (session 8) it must tidy all
four blocks into the box, on its own.

Today it cannot tidy anything yet. Your job: learn how its body works, joint
by joint, so you can train it later.

## The desk tour

1. Find the four toy blocks in their row and the green toy box on the desk.
2. The small view in the corner is the **wrist camera** — what your bot sees.
   Drag the main view to orbit and zoom; the wrist view moves with the
   gripper.
3. Press **Restart**: the bot returns to its rest pose and the blocks line
   up again. You will use this a lot.

## Get a feel for the joints

The SO-101 has six joints: five arm joints and the gripper. One slider each.

1. Move **Base (pan)** to +45°. Seen from above, which way did the bot turn?
2. Type `-45` into the **Base (pan)** box and press Enter. Try to drag the
   slider past either end: it clamps at the joint's limit. The bot cannot
   bend further than its body allows.
3. Using only **Shoulder (lift)** and **Elbow**, lift the gripper as high as
   it goes. Watch the wrist camera: the world tilts, the bot does not care.
4. Open and close the **Gripper**. Note its range.
5. **Wrist (roll)** spins the gripper without moving it. Why would a tidying
   robot want that?

## Try to tidy one block

1. Using the sliders only, touch the red block with the gripper — without
   knocking it off the desk.
2. Harder than it looks? Six joints fight each other, and small changes in
   one move the gripper somewhere else entirely. This is why your bot needs
   training — and why the next sessions exist.

## Stretch goal

Park the gripper directly above the green toy box, open, ready to drop.

> Bedtime is eight sessions away. Plenty of time to train your bot.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
