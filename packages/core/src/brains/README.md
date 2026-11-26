# Brains

## Overview

Robot "brains": learned controllers that drive a whole robot from ONNX policies instead of hand-written
kinematics. This directory is a grouping layer only; it holds no source files of its own.

Today it contains one brain, the Microduck quadruped, which implements the engine's `ControlLoop`
interface and is attached by `src/main.ts` when an exercise's manifest declares a `brain` block.

## Subdirectories & Boundaries

- Microduck: [./microduck/README.md](./microduck/README.md) - The Microduck quadruped brain: joint/observation
  constants, the power state machine, observation assembly, ONNX policy loading and validation, the skill
  controller, and `MicroduckBrain` as the `ControlLoop` implementation.
