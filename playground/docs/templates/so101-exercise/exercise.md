---
# Copy this folder to playground/exercises/lerobot-so101/<NN-your-exercise>/ and edit.
# Every key is explained in playground/docs/writing-exercises.md ("exercise.md reference").
title: Your Exercise Title
scene: scene.xml
files:                                   # the shared SO-101 and its tabletop: keep these five lines
  scene.xml: scene.xml
  so101.xml: ../../../robots/so101/so101.xml
  so101_tabletop.xml: ../../../robots/tabletop/so101_tabletop.xml
  textures/wood.png: ../../../robots/tabletop/textures/wood.png
  assets/: ../../../robots/so101/assets/
controls:
  pad: joints                            # keyboard and joystick control of the joints
  units: deg                             # sliders, boxes and `initial` in degrees
  labels:
    shoulder_pan: Base (pan)
    shoulder_lift: Shoulder (lift)
    elbow_flex: Elbow
    wrist_flex: Wrist (flex)
    wrist_roll: Wrist (roll)
    gripper: Gripper
initial:                                 # the start pose, also used by Restart and /sim/reset
  shoulder_lift: -30
  elbow_flex: 45
  wrist_roll: -90
camera:
  position: [1.1, -1.1, 0.7]
  target: [0.2, 0, -0.2]
python:                                  # delete this section for an exercise without code
  starter: main.py
---

## Goal

One sentence: what the participant will be able to do at the end.

## Run it

1. Press **▶ Run**.
   - Say what the arm does and what the terminal shows.

   You should see lines like these (times and angles vary):
   ```
   [INFO] [1.000000000] [template_node]: elbow_flex = 0.785 rad
   ```
2. Press **■ Stop** to end the program.

## How it works

- Explain the one new idea, pointing at the lines of `main.py` that use it.

## Try this

1. A small change that uses the new idea.
2. A harder one.
