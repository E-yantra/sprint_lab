# Robots

## Overview
Groups the robot models and policy bundles the exercises load. Each robot
directory holds MJCF models, meshes and a `PROVENANCE.md` recording the upstream
source, commit and any local changes. `microduck` additionally ships a Python
post-processing script.

## Subdirectories & Boundaries
- microduck: [./microduck/README.md](./microduck/README.md) - Microduck quadruped MJCF models, onshape-to-robot configs, and `add_backlash.py` for injecting passive backlash joints
- microduck-policies: [./microduck-policies/README.md](./microduck-policies/README.md) - Pre-trained ONNX locomotion and ball policies for Microduck
- so101: [./so101/README.md](./so101/README.md) - SO-101 arm model, with `CHANGELOG.md` and `PROVENANCE.md`
- tabletop: `LICENSE` and `PROVENANCE.md` only
