# python

## Overview
The Python side of the browser runtime. These packages are loaded into Pyodide
by the page's worker (`src/python/worker-core.ts`) and give a participant's
program the ROS 2 and MQTT APIs it would have on a real robot, backed by the
simulator's in-page graph and broker instead of sockets and threads.

`python/` itself holds no source files; it groups three packages:

- `simlab` — the bridge to the page, the generated ROS message classes, and the
  program runner.
- `rclpy` — the ROS 2 client library (nodes, topics, services, actions,
  parameters, executors, clocks).
- `paho` — the MQTT client library.

## Subdirectories & Boundaries
- simlab: [./simlab/README.md](./simlab/README.md) — `bridge` (JSON operations
  and the event inbox), `msgs` (message/service/action classes built from
  `interfaces.json`), and `runner` (runs a program and reports its outcome).
- rclpy: [./rclpy/README.md](./rclpy/README.md) — the ROS 2 API surface: `Node`,
  publishers, subscriptions, services, clients, timers, executors, parameters,
  logging, QoS, clocks, and the `action` subpackage.
- paho: [./paho/README.md](./paho/README.md) — the paho-mqtt 2.1 client API over
  the page's MQTT broker.
