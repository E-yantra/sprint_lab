# Provenance

Source: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0). The model card states the Apache-2.0 license; the repo
ships no separate LICENSE file, so `LICENSE` here is the standard Apache-2.0 text.

Files used verbatim:

- `so101_tabletop.xml` — the scene MJCF
- `textures/wood.png` — the cube wood-grain texture

## Changes made for the playground

1. **Cube spawn positions** (the only edit to `so101_tabletop.xml`): the original
   spawns all four cubes at the same pose `(0.23, 0, 0.015)` and randomizes their
   poses on every reset via `env.py`. The playground has no reset randomization —
   Restart restores the file's poses — so stacked cubes would explode on contact.
   The four cubes are spread into a row: red `(0.23, -0.12)`, green `(0.23, -0.06)`,
   blue `(0.23, 0)`, yellow `(0.23, 0.05)`, all at `z = 0.015` (resting on the table).

2. **Arm attachment**: the original expects `env.py` to attach the Menagerie
   SO-101 at the `so101_mount` site. Exercises instead include
   [`../so101/so101.xml`](../so101/so101.xml) next to this file; the arm's base is
   at the origin, which is exactly the mount site, so no pose math is needed and
   the robot file is untouched.

The wood texture is kept and served with the scene; the playground's renderer
falls back to the material tint colours on boxes (no UVs), which matches the
original's look.
