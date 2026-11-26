---
title: Microduck
scene: scene.xml
files:
  scene.xml: scene.xml
  microduck_scene.xml: ../../../robots/microduck/scene.xml
  robot_allcollisions.xml: ../../../robots/microduck/robot_allcollisions.xml
  assets/: ../../../robots/microduck/assets/
  policies/velstand.onnx: ../../../robots/microduck-policies/velstand.onnx
  policies/alpha_sitstand.onnx: ../../../robots/microduck-policies/alpha_sitstand.onnx
  policies/alpha_ground_pick.onnx: ../../../robots/microduck-policies/alpha_ground_pick.onnx
keyframe: STAND
controls:
  pad: duck
brain:
  type: microduck
  policies:
    walk: policies/velstand.onnx
    sitstand: policies/alpha_sitstand.onnx
    ground_pick: policies/alpha_ground_pick.onnx
camera:
  follow: trunk_base
  inset: head_camera
---

## Meet the Microduck

The Microduck is a 25 cm, 800 g walking robot from Pollen Robotics: 14 servos (five in each leg,
four in the neck and head), an IMU in its body and a camera in its head. It has no arms.

Its walking, sitting and picking are **neural networks**, trained in simulation with reinforcement
learning and published as files. The duck you see runs those same files, 50 times a second.

## Drive it

| Control | Keyboard | Gamepad |
|---|---|---|
| Start the policy (tap again to stop it) | Enter | Start |
| Walk and strafe / turn (move mode) | W A S D / ← → | left stick / right stick |
| Stick modes: move, head, head + move, body + head | J, I, L, K | D-pad ← ↑ → ↓ |
| Sit down / stand up | R | A |
| Pick from the ground | G | B |
| Back to the home pose | hold Enter 1.5 s | hold Start |

## Things to try

1. Press Start, then walk around. Watch the small corrections while it stands still.
2. Switch to head mode (I) and look around through the head camera in the corner.
3. Sit down and stand up again; try a ground pick.
4. While it walks, press Start to turn the policy off. A floating robot stays up only while its
   control keeps it up.

## Credits

Model: [microduck_rl](https://github.com/pollen-robotics/microduck_rl) by Pollen Robotics. The XML is
Apache-2.0; the meshes are [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
(non-commercial). Policies: [pollen-robotics/microduck-policies](https://huggingface.co/pollen-robotics/microduck-policies)
(Apache-2.0). Robot runtime: [microduck](https://github.com/pollen-robotics/microduck).
