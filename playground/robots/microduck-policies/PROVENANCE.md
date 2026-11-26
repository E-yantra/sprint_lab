# Microduck policies

- Source: Hugging Face [pollen-robotics/microduck-policies](https://huggingface.co/pollen-robotics/microduck-policies),
  revision `665ae4eb20bfe13bca1ef4ea6d4bb6b4a096e448` (2026-10-12). License: Apache-2.0 (model card), Copyright Pollen Robotics.
- Copied unchanged: the ten `.onnx` policies, `manifest.json` and `README.md`. Each policy is `obs[1,61] -> actions[1,14]`,
  run at 50 Hz; `manifest.json` describes them (`velstand.onnx` is the robot's walk policy).
- Trained with [microduck_rl](https://github.com/pollen-robotics/microduck_rl) (mjlab); run on the robot by
  [microduck](https://github.com/pollen-robotics/microduck).
