# Design Sitemap

Index of the design artifacts for `physical-ai-sim-lab`. Each design is a
specification: it states the problem, the decisions, the architecture and the
success criteria. Implementation plans live separately in
`docs/superpowers/plans/` and are historical records, not live specifications.

## Designs

| Design | Date | Status | Covers | Contracts |
|---|---|---|---|---|
| [Part 1: browser MuJoCo sim with the SO-101](./2026-10-13-part1-browser-sim-design.md) | 2026-10-13 | draft | MuJoCo WASM engine, three.js renderer, exercise format, offline cache, hosting | [src/engine](../../src/engine/README.md), [src/render](../../src/render/README.md), [src/exercise](../../src/exercise/README.md), [src/ui](../../src/ui/README.md), [public](../../public/README.md) |
| [Part 2: Python and ROS 2 in the browser](./2026-10-14-part2-python-ros2-design.md) | 2026-10-14 | draft | Pyodide worker, `rclpy` shim, in-page ROS 2 graph, controllers, VS Code-style workbench | [src/python](../../src/python/README.md), [src/ros](../../src/ros/README.md), [src/ros/cli](../../src/ros/cli/README.md), [src/ros/controllers](../../src/ros/controllers/README.md), [python/rclpy](../../python/rclpy/README.md), [src/ui](../../src/ui/README.md) |
| [MQTT in the browser](./2026-10-17-mqtt-design.md) | 2026-10-17 | draft | In-page MQTT broker, `mosquitto_*` CLI, `paho-mqtt` shim, PacBot theme | [src/mqtt](../../src/mqtt/README.md), [python/paho](../../python/paho/README.md), [python/paho/mqtt](../../python/paho/mqtt/README.md) |
| [Microduck: a walking biped driven by its own trained policies](./2026-10-24-microduck-design.md) | 2026-10-24 | draft | ONNX policy inference, the Microduck brain, `ControlLoop`, duck pad | [src/brains/microduck](../../src/brains/microduck/README.md), [src/policy](../../src/policy/README.md), [src/pad](../../src/pad/README.md), [public/robots/microduck-policies](../../public/robots/microduck-policies/README.md) |
| [Forest Airport arena](./2026-10-29-forest-airport-arena-design.md) | 2026-10-29 | approved | One 10 × 10 ft arena generated from one geometry source: sim floor, MJCF arena, printable tape guide, three sandboxes | [scripts/forest-airport](../../scripts/forest-airport/README.md), [public/robots](../../public/robots/README.md), [src/pad](../../src/pad/README.md) |

## Implementation plans

Historical records of how each design was built. Their checkboxes are not
maintained; the code and the contracts are the source of truth for what exists.

| Plan | Design |
|---|---|
| [Part 1: browser sim](../superpowers/plans/2026-10-13-part1-browser-sim.md) | Part 1 |
| [Part 2a: ROS graph and controllers](../superpowers/plans/2026-10-14-part2a-ros-graph-and-controllers.md) | Part 2 |
| [Part 2b: code area and pop-outs](../superpowers/plans/2026-10-16-part2b-code-area-and-popouts.md) | Part 2 |
| [Part 2c: VS Code workbench](../superpowers/plans/2026-10-17-part2c-vscode-workbench.md) | Part 2 |
| [Part 2d: Python rclpy](../superpowers/plans/2026-10-17-part2d-python-rclpy.md) | Part 2 |
| [Part 2e: MQTT](../superpowers/plans/2026-10-17-part2e-mqtt.md) | MQTT |
| [Microduck](../superpowers/plans/2026-10-24-microduck.md) | Microduck |
| [Forest Airport arena](../superpowers/plans/2026-10-29-forest-airport-arena.md) | Forest Airport |

## Known gaps

These are not designs yet. Each needs a brainstorm before a draft.

- **Khoj-o-Drone has no Python starters.** Five exercises
  (`1b-altitude-hold` through `2c-survivor-navigation`) ship `exercise.md` and
  `scene.xml` only, so the theme teaches flight by hand-driving the drone
  rather than by writing code.
- **Twelve of 27 exercises have no starter.** Three Forest Airport sandboxes,
  five Khoj-o-Drone, three SO-101 (`01`, `02`, `09`) and Microduck `01`.

## Conventions

- One design per feature or subsystem. Do not bundle unrelated work.
- A design states its status in the header: `draft`, `approved` or `superseded`.
- A design names the contracts it governs, so a drift report can check both
  directions: design to code, and code to design.
- When a design and a contract disagree, the design wins for intent and the
  contract wins for what the code actually does. Fix whichever is wrong.
