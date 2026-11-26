# Exercises

## Overview
Groups every exercise theme shipped with the simulator. Each theme directory
holds one or more task directories, and each task directory carries an
`exercise.md` task page plus, where the task is a coding exercise, a Python
starter and a MuJoCo `scene.xml`.

`index.json` is the generated exercise index the app reads to build its task
list; it is a data asset, not source.

## Subdirectories & Boundaries
- lerobot-so101: [./lerobot-so101/README.md](./lerobot-so101/README.md) - SO-101 arm sequence: forward and inverse kinematics, actions, services, parameters
- microduck: task pages and scenes only, no starter source
