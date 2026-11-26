# ROS 2

## Overview

A ROS 2 implementation that runs entirely in the page: a graph of nodes, topics, services and actions with
QoS compatibility rules, a message/service/action interface registry, parameters, a simulated clock, and the
bridge that attaches the simulator to the graph.

There is no DDS. `Graph` is the transport; `SimRos` ticks the clock and the controllers; `src/ros/cli` gives
students a `ros2` command line over the same graph, and Python's `rclpy` shim talks to it through the bridge.

| File | Role |
| --- | --- |
| `graph.ts` | `Graph`: nodes, publishers, subscriptions, services, clients, logging |
| `messages.ts` | `Interfaces`: message/service/action definitions, defaults, YAML/Python rendering |
| `actions.ts` | `ActionServer`/`ActionClient` built on services and topics |
| `params.ts` | `ParameterHost`: declare/get/set with change callbacks |
| `param-file.ts` | YAML parameter file dump/load |
| `clock.ts` | ROS time conversion, `/clock` publisher, ticker |
| `names.ts` | Node name validation, namespace normalisation, name resolution |
| `config.ts` | `controllerLayout(sim, ros)`: which controllers an exercise gets |
| `sim-ros.ts` | `attachSimRos`: wires the sim to the graph |

## Interface

### Graph (`graph.ts`)

- `QoS`, `DEFAULT_QOS`, `RosTime`.
- `GraphNode`, `Endpoint`, `TopicInfo`, `ServiceInfo`.
- `Publisher`, `Subscription`, `ServiceServer`, `ServiceClient`.
- `LogLevel`, `GraphError`, `incompatiblePolicy(a, b)`.
- `Graph` — `addNode`, `removeNode`, `removeOwner`, `hasNode`, `nodes`, `createPublisher`, `createSubscription`,
  `createService`, `createClient`, `log`, `topics`, `services`, `onChange`.

### Interfaces (`messages.ts`)

- `Kind`, `Message`, `FieldType`, `FieldDef`, `ConstantDef`, `MessageDef`, `ServiceDef`, `ActionDef`, `Registry`.
- `MessageError`, `FieldPathError`, `isPrimitive`, `pyFloat`, `yamlString`.
- `Interfaces` — `resolve`, `message`, `service`, `action`, `types`, `defaults`, `fill`, `toYaml`, `toPython`,
  `showLines`, `packages`, `packageTypes`, `fieldLines`.

### Actions (`actions.ts`)

- `GoalStatus`, `STATUS_NAMES`, `CancelCode`, `Uuid`, `uuidHex`, `randomUuid`.
- `ServerGoal`, `ActionServerHandlers`, `ActionServer`.
- `ClientGoal`, `ActionClient`.

### Parameters (`params.ts`, `param-file.ts`)

- `ParamValue`, `ParamType`, `PARAM_SERVICES`, `encodeParam`, `decodeParam`.
- `ParameterHost` — `declare`, `get`, `onChange`, `destroy`.
- `ParamFileError`, `dumpParameterFile(fqn, params)`, `parametersFromFile(text, fqn, useWildcard, reparse)`.

### Clock (`clock.ts`)

- `toRosTime`, `fromRosTime`, `fromRosDuration`.
- `ClockPublisher`, `Ticker`.

### Names (`names.ts`)

- `RosNameError`, `validateNodeName`, `normalizeNamespace`, `resolveName`, `fullyQualifiedNode`, `isHidden`.

### Wiring (`config.ts`, `sim-ros.ts`)

- `ControllerLayout`, `controllerLayout(sim, ros)` — defaults to `arm_controller` + `gripper_controller`.
- `SimRos`, `attachSimRos(graph, sim, layout, hooks)` — `tick`, `abortAll`, `dispose`.

## Invariants

- `[graph.ts:Graph.createService]` throws `GraphError` when a service already has a server; a second server must
  wait for the first to be removed.
- `[graph.ts:Graph]` throws `GraphError` when two publishers on the same topic declare incompatible types.
- `[graph.ts:incompatiblePolicy]` implements the ROS 2 QoS compatibility rules (reliability, durability, deadline,
  liveliness); an incompatible subscription never receives messages.
- `[graph.ts:Graph.removeOwner]` removes every endpoint owned by a node in one call, so disposing a controller
  cannot leave dangling publishers.
- `[names.ts:validateNodeName]` throws `RosNameError` for names that are not valid ROS 2 node names.
- `[names.ts:isHidden]` hides names starting with `_` from listings; the CLI's `_ros2cli` node relies on it.
- `[actions.ts:KEEP_ENDED]` bounds the ended-goal history at 100 per server.
- `[actions.ts:ActionServer]` exposes exactly three services and two topics per action, matching the ROS 2 action
  interface layout.
- `[messages.ts:Interfaces.fill]` fills missing fields with type defaults; `[messages.ts:Interfaces.resolve]`
  throws `MessageError` for an unknown type.
- `[params.ts:ParameterHost.declare]` records the value's type at declaration time; `[params.ts:ParameterHost.get]`
  throws for an undeclared name, and `[params.ts:ParameterHost]` reports `successful: false` with a reason rather
  than throwing when a service call targets an undeclared parameter.
- `[sim-ros.ts:attachSimRos]` returns a `SimRos` whose `dispose` removes every node it created; `src/main.ts`
  disposes it before attaching a new exercise.
- `[sim-ros.ts:attachSimRos]` calls `graph.removeOwner('sim')` when construction fails part-way, so a half-built
  simulator cannot block the next attach.

## Side Effects

- `[graph.ts:Graph]` is mutable shared state: every publisher, subscription, service and parameter lives in it
  for the page's lifetime unless removed.
- `[graph.ts:Graph.log]` publishes to `/rosout`, which the terminal subscribes to.
- `[sim-ros.ts:attachSimRos]` creates the `simulator` and `joint_state_broadcaster` nodes and the exercise's
  controllers, and ticks them from the frame loop.
- `[sim-ros.ts:SimRos.abortAll]` cancels every running action goal; `src/main.ts` calls it on reset and on an
  unstable simulation.
- `[clock.ts:ClockPublisher]` publishes `/clock` from the sim's time, so `use_sim_time` consumers follow physics.
- `[param-file.ts:parametersFromFile]` parses YAML and can re-parse values through the interface registry.

## Subdirectories & Boundaries

- CLI: [./cli/README.md](./cli/README.md) - The in-page `ros2` command line: parsing, tab completion, and one
  handler per subcommand over the live graph.
- Controllers: [./controllers/README.md](./controllers/README.md) - The `ros2_control`-style controllers:
  joint state broadcaster, simulator services, joint trajectory and parallel gripper.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
