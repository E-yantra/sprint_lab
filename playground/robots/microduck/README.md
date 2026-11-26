# Microduck Robot Model

## Overview
Component package holding the Microduck quadruped model, exported from
`pollen-robotics/microduck_rl` through onshape-to-robot. It contains the MJCF
robot and scene variants, the onshape-to-robot configs that produced them, and
`add_backlash.py`, a post-import script that injects passive gearbox-backlash
joints into an exported MJCF.

The exercises use `scene.xml`, which includes `robot_allcollisions.xml`. The
`*_backlash` variants are the same models with backlash joints added.

## Interface
- `add_backlash.py` — CLI script; `build_backlash_default(half_range_rad, damping, armature, frictionloss, total_deg)` -> MJCF `<default class="backlash">` block `[add_backlash.py:build_backlash_default]`
- `add_backlash.py:main()` -> exit code; rewrites the MJCF file in place `[add_backlash.py:main]`
- CLI flags: `xml` (positional), `--backlash-deg` (default 2.0), `--damping` (0.01), `--armature` (0.001), `--frictionloss` (0.0), `--joint-class` (`chosen_actuator`), `--exclude` (regex) `[add_backlash.py:main]`
- Regexes: `JOINT_RE` matches a self-closing `<joint .../>` line; `ATTR_RE` extracts `name="value"` attributes `[add_backlash.py:JOINT_RE]`
- MJCF models: `robot_allcollisions.xml`, `robot_allcollisions_backlash.xml`, `robot_allcollisions_rollers.xml`, `robot_allcollisions_rollers_backlash.xml`, `robot_walk.xml`, `robot_walk_backlash.xml` `[robot_allcollisions.xml]`
- Scenes: `scene.xml`, `scene_backlash.xml`, `scene_ball.xml`, `scene_rollers.xml`, `scene_walk.xml`, `scene_walk_backlash.xml` `[scene.xml]`
- Configs: `config_mjcf_allcollisions.json`, `config_mjcf_allcollisions_backlash.json`, `config_mjcf_allcollisions_rollers.json`, `config_mjcf_allcollisions_rollers_backlash.json`, `config_mjcf_walk.json`, `config_mjcf_walk_backlash.json` `[config_mjcf_allcollisions_backlash.json]`
- Supporting MJCF: `additional.xml`, `ball.xml`, `joints_properties.xml`, `sensors.xml`, `files.json` `[additional.xml]`
- Data assets (not source): `assets/*.part` mesh metadata, `assets/.indexignore` (files the app does not download), `LICENSE`, `PROVENANCE.md`

## Invariants
- `add_backlash.py` aborts with exit code 1 if the file already contains `class="backlash"`, so it is not idempotent and must run once `[add_backlash.py:main]`
- `add_backlash.py` aborts with exit code 1 if no `<worldbody>` is found, or if no joints match `--joint-class` `[add_backlash.py:main]`
- `--backlash-deg` is the TOTAL peak-to-peak play; the joint range is symmetric `±deg/2` `[add_backlash.py:main]`
- Injected joints are named `passive_<name>_backlash` with `type="hinge"` and `class="backlash"`, so existing `^(?!passive_).*` actuator regexes exclude them automatically `[add_backlash.py:main]`
- Each injected joint copies the source joint's `axis` (default `0 0 1`) and `pos` when present `[add_backlash.py:main]`
- The backlash default uses `solreflimit="0.01 1"` and `solimplimit="0.95 0.999 0.0001 0.5 2"`, because the default `solref` lets a range this small overshoot its limits about 2x under load `[add_backlash.py:build_backlash_default]`
- The defaults block is inserted immediately before `<worldbody>` `[add_backlash.py:main]`
- No XML sets a timestep; each exercise's wrapper scene sets 0.005 s, as training does `[PROVENANCE.md]`
- `robot_allcollisions.xml` camera `head_camera` is corrected to `quat="0.707107 0 0 -0.707107"` so it looks forward out of the lens with the image upright `[PROVENANCE.md]`

## Side Effects
- `add_backlash.py` reads the target MJCF file and rewrites it in place `[add_backlash.py:main]`
- Prints a summary of the added joints, or an error message, to stdout `[add_backlash.py:main]`
- Returns a process exit code via `sys.exit(main())` `[add_backlash.py:main]`

## Verification
- Run: `npm test` (repo-level vitest suite; this directory holds MJCF models and a standalone Python post-processing script)
