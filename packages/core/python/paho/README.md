# paho

## Overview
Namespace package for the browser's paho-mqtt shim. `paho/__init__.py` carries
only a docstring; the implementation lives in `paho/mqtt`, which reimplements
paho-mqtt 2.1's client API on top of the page's MQTT broker.

## Interface
- `[__init__.py]` — package docstring only; no symbols are defined here.
- mqtt: [./mqtt/README.md](./mqtt/README.md) — the `Client`, message classes,
  enums, MQTT 5 properties and reason codes that make up the paho API surface.

## Invariants
- `["None"]` — no invariants are declared in `paho/__init__.py`.

## Side Effects
- `["None"]` — importing `paho` performs no I/O and registers no bridge sinks.

## Verification
- Run: `npm test`
