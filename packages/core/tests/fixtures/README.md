# fixtures

## Overview
Static inputs the core tests load. Nothing here is served by the app.

## Subdirectories & Boundaries
- `content/exercises/` — fixture exercises the core tests open as test vehicles:
  front-matter and scene copies of LeRobot 01 and 02 and PacBot 2A. Their robot
  paths (`../../../robots/...`) resolve to `playground/robots/` in the tests.
- `ros-names.json` — name fixtures for the ROS 2 name-validation tests.

## Invariants
- A fixture exercise does not follow the playground: change it only together
  with the tests that use it. (The PacBot boilerplate fixtures, which must match
  the published files, moved to `grader/solutions/`.)

## Side Effects
- None.

- `car.xml`: a copy of the Niti Vahan car model (an Ackermann car with a four-wheel layout), used by the pad's car tests so they do not depend on the playground's robots.
