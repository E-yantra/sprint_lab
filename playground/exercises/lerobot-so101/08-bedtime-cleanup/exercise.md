---
title: Bedtime Cleanup
scene: scene.xml
files:
  scene.xml: scene.xml
  so101.xml: ../../../robots/so101/so101.xml
  so101_tabletop.xml: ../../../robots/tabletop/so101_tabletop.xml
  textures/wood.png: ../../../robots/tabletop/textures/wood.png
  assets/: ../../../robots/so101/assets/
  tuned.yaml: tuned.yaml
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
python:
  starter: main.py
---

## Goal

Bedtime. The bot must tidy on its own, and you must be able to *tune* it
without stopping it — that is what **parameters** are for. Today: a
timer-driven node whose behaviour you adjust live from the terminal, then
the pieces of the full cleanup.

## Run it

1. Press **▶ Run**. The wrist waves without stopping. A timer sends its
   next angle 10 times a second.
2. Type these in the terminal:
   ```
   ros2 param list /param_waver
   ros2 param get /param_waver wave_hz
   ros2 param set /param_waver wave_hz 1.0
   ```
   `get` prints `Double value is: 0.5`, `set` prints `Set parameter
   successful`, and the wave speeds up at once.
3. Try `ros2 param set /param_waver wave_hz 5.0`. The node refuses it (its
   callback checks the range), and the terminal says why:
   ```
   Setting parameter failed: wave_hz must be between 0.05 and 2.0
   ```

## How it works

- `declare_parameter('wave_hz', 0.5)` gives a parameter its name and
  default. Its type (double) comes from the default.
- `add_on_set_parameters_callback` checks every new value first. Returning
  `successful=False` refuses it.
- `amplitude` needs no callback: its `ParameterDescriptor` gives it a
  `floating_point_range`, and ROS 2 refuses values outside it before any
  callback runs.
- `get_parameter('wave_hz').value` reads the current value on every tick.
- `create_timer(0.1, self.tick)` runs `tick` 10 times a second of
  simulation time.

## Try this

1. Set `amplitude` to `0.3` from the terminal.
2. Now try `ros2 param set /param_waver amplitude 2.0`. This time the
   descriptor refuses it, with the range:
   ```
   Setting parameter failed: Parameter amplitude out of range Min: 0.0, Max: 1.2, value: 2.0
   ```
   The real arm checks the same range, with the same message.
3. Run `ros2 param set /param_waver wave_hz 1`, without a decimal point.
   Parameters are typed, and an integer is not a double.
4. **Save a tuning.** `ros2 param dump /param_waver` prints every parameter
   in the format of a *parameter file*. On the real arm you would save it
   (`ros2 param dump /param_waver > my_params.yaml`) and load it next time.
5. **Load a tuning.** This exercise comes with one: open `tuned.yaml` in the
   Explorer. Then
   ```
   ros2 param load /param_waver tuned.yaml
   ```
   prints a line for each parameter it sets, and the wave changes at once.
6. Press **Pause**: the timer pauses too, because nodes use sim time in
   the browser (`use_sim_time` is true). On the real arm it is false, and
   the code stays the same.
7. Add a string parameter `joint` (default `wrist_flex`) that chooses
   which joint waves.
8. **The cleanup plan.** The bot has everything it needs — you have seen
   each piece:
   - session 3: where the palm and the blocks are (`/joint_states`,
     `/sim/<colour>_cube/pose`),
   - session 4: angles that reach a point (`solve_ik`),
   - session 6: grip, lift and release (the two action clients),
   - session 7: `/sim/reset` between attempts.
   Sketch the cleanup as pseudocode with a neighbour: for each block
   colour, reach above it, lower, grip, lift, carry above the box, open.
   What is still missing? (A way to know the *approach direction* — the
   wrist pose that points the jaws down. Session 9's take-home is where
   that leads.)

> Four blocks, one box, no hands. That is session 9's challenge.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
