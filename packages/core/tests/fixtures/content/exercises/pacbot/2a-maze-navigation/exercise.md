---
title: "PacBot 2A: Maze Navigation"
scene: scene.xml
files:
  scene.xml: scene.xml
  bot.xml: bot.xml
python:
  starter: task_2a_boilerplate.py
controls:
  pad: drive
  units: rad
  labels:
    left_wheel: Left wheel (rad/s)
    right_wheel: Right wheel (rad/s)
camera:
  position: [1.54, 1.54, 5.2]
  target: [1.54, 1.54, 0]
grid: { cell: 0.22, from: [-0.11, -0.11], to: [3.19, 3.19] }
---

# Test fixture

A copy of `playground/exercises/pacbot/2a-maze-navigation`'s front matter and files, which the core tests open as a test vehicle. It does not follow the playground: change it only with the tests that use it.
