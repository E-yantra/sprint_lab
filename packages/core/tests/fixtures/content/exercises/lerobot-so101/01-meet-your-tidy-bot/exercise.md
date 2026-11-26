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

# Test fixture

A copy of `playground/exercises/lerobot-so101/01-meet-your-tidy-bot`'s front matter and files, which the core tests open as a test vehicle. It does not follow the playground: change it only with the tests that use it.
