# LeRobot SO-101 07: Ask The Bot

## Overview
Exercise starter for the SO-101 arm series. Services: the node calls one
(`/sim/reset`) and then offers its own (`add_two_ints`). It demonstrates both
sides of the ROS 2 service pattern in a single node.

## Interface
- `ServiceNode` — node `service_node`; `reset_sim`, `add_two_ints` `[main.py:ServiceNode]`
- `ServiceNode.reset_sim()` — calls `/sim/reset` and logs the reply `[main.py:reset_sim]`
- `ServiceNode.add_two_ints(request, response)` -> response with `sum = a + b` `[main.py:add_two_ints]`
- `main()` — resets the sim, then spins to serve requests `[main.py:main]`
- Data assets (not source): `exercise.md`

## Invariants
- `reset_sim` logs an error and returns if `/sim/reset` is not available within 2 s `[main.py:reset_sim]`
- `reset_sim` uses the asynchronous client call plus `rclpy.spin_until_future_complete`, not a blocking call `[main.py:reset_sim]`
- `add_two_ints` sets `response.sum` from `request.a + request.b` and returns the response object `[main.py:add_two_ints]`
- The service is registered under the relative name `add_two_ints` `[main.py:ServiceNode]`

## Side Effects
- Service client on `/sim/reset` (`std_srvs/Trigger`) `[main.py:ServiceNode]`
- Service server for `example_interfaces/AddTwoInts` named `add_two_ints` `[main.py:ServiceNode]`
- Logs the reset reply's `success` and `message`, and each addition `[main.py:reset_sim]`
- Initialises and shuts down the ROS 2 context `[main.py:main]`

## Verification
- Run: `npm test` (repo-level vitest suite; this directory is a Python exercise starter with no local test runner)
