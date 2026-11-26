# physical-ai-sim-lab — Part 2: Python and ROS 2 in the browser

Date: 2026-10-14
Status: draft, awaiting review
Builds on: [Part 1 spec](2026-10-13-part1-browser-sim-design.md), branch
`offline-switch-reset` (service worker, in-place exercise switching)

## Purpose

The workshop teaches ROS 2 on the LeRobot SO-101. Participants write
standard ROS 2 Python (`rclpy`) in the browser: nodes, topics, services,
actions, parameters and timers. That code drives the simulated arm. The same
code later drives a physical SO-101 on a lab machine running real ROS 2,
unchanged.

Nothing is installed on participants' laptops. Python runs in the browser
(Pyodide), next to the MuJoCo simulator from Part 1. Real ROS 2 does not run
in the browser: the browser build of ROS 2 (`rmw_wasm`) still has no
actions, parameters or QoS. So Part 2 ships our own `rclpy`-compatible
library. The sim and the real-arm node expose the same ROS interfaces, so
participants' code cannot tell them apart.

## Success criteria

1. In an exercise with Python, a participant presses **Run** and their
   `rclpy` node moves the simulated SO-101 within 3 s on a warm cache
   (≤ 10 s when Python is downloaded for the first time on venue Wi-Fi).
2. These standard `rclpy` patterns work as on real ROS 2 Lyrical:
   publishers, subscriptions, timers, service servers and clients,
   action servers and clients (feedback, result, cancel), parameters, logging
   and `spin`. That includes code that blocks: `time.sleep()` in an action
   server, `rate.sleep()`, `spin_until_future_complete`.
3. A runaway program (`while True: pass`) never freezes the page. **Stop**
   ends it within 1.5 s.
4. A `ros2` terminal in the page answers the common `ros2` CLI commands
   (list below) about the sim's ROS graph.
5. A Python program written against the interface contract
   (`docs/ros-interfaces.yaml`) runs unchanged on a real SO-101 driven by the
   e-Yantra ROS 2 node (separate spec) on Ubuntu 26.04 + ROS 2 Lyrical.
6. After the first visit, Python exercises work with the network off.
7. Exercises without Python download nothing extra on first load
   (Pyodide downloads later, in the background).
8. Works in current Chrome, Edge, Firefox and Safari, from GitHub Pages
   (staging) and from e-yantra.org (production).

## Decisions

| Topic | Decision | Why |
|---|---|---|
| ROS 2 target | **Lyrical Luth** (May 2026, LTS to May 2031) on Ubuntu 26.04 | Newest LTS. Every package we need is released for it (ros2_control 6.12, ros2_controllers 6.10, control_msgs 6.10, MoveIt 2.15, rosbridge 4.2). Its Python (3.14) matches Pyodide's. |
| Python runtime | **Pyodide pinned to 314.0.7** (CPython 3.14.2), self-hosted under `vendor/pyodide/` | Official CPython for WebAssembly. Same Python version as Ubuntu 26.04. About 6.3 MB gzipped (3.5 MB engine + 2.5 MB stdlib + 0.3 MB loader). |
| Where Python runs | A **module Web Worker**, not the page thread | A stuck or slow program never freezes rendering or physics. Proven in the spike: no frame gap over 33 ms while Python blocked. |
| Python ↔ page | Python → page: `postMessage`. Page → Python: a **SharedArrayBuffer inbox**, waited on with `Atomics.wait` | Lets Python block like real ROS (`spin`, `sleep`, waiting for a response) and still receive messages. Spike: a round trip to the page takes 0.1–0.2 ms. |
| Cross-origin isolation (needed for SharedArrayBuffer) | The app's service worker adds `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` to every response. The first visit reloads once. Production can send the headers itself, which removes that reload. | GitHub Pages cannot send custom headers. The spike proved this works in Chrome 155 and Firefox 157, including offline. |
| `rclpy` | Our own pure-Python package with the same API as Lyrical's `rclpy` (10.0.x) | Real `rclpy` cannot run actions in the browser. Participants write standard code, so the library can be swapped later. |
| Message types | **Generated** at build time from the official `.msg/.srv/.action` files of the Lyrical releases, vendored with provenance | Field names, constants and defaults match real ROS exactly. Nobody types them by hand. |
| Interface contract | `docs/ros-interfaces.yaml`, following standard ros2_control naming (`joint_state_broadcaster`, `joint_trajectory_controller`, `parallel_gripper_action_controller`) | One list that the sim is tested against and the real-arm node implements. |
| Real-arm driver | Out of scope here. Our own ROS 2 node over **upstream LeRobot `SO101Follower`** (separate spec) | Hugging Face publishes no ROS 2 driver. Its official driver is LeRobot's Python class. |
| Code editor | **CodeMirror 6** (Python mode) | About 150 KB. Monaco would add several MB. |
| Loading | Pyodide is loaded **lazily**: when a Python exercise opens, or in the background after the first exercise when the index contains Python exercises | Part 1 exercises stay at ~10 MB. The background load makes Python available offline. |
| LAN backup | `serve:lan` stays simulator-only. Python shows a message that it needs HTTPS. | Production is e-yantra.org over HTTPS. Browsers allow SharedArrayBuffer only on secure pages. |
| Extra Python packages | **numpy** (Pyodide's 2.4.6 wheel), self-hosted, loaded only when the code imports it | Useful for kinematics. Nothing else in v1. |

New runtime dependencies: `pyodide` (pinned 314.0.7, files vendored),
`@codemirror/*` (view, state, commands, language, lang-python). Nothing else.

## Architecture

```
Main page thread                                   Python thread (module Web Worker)
──────────────────────────────────────────         ──────────────────────────────────
Sim (Part 1, unchanged API)                        Pyodide 314 (CPython 3.14)
ros/graph.ts      message bus: nodes, topics,  ◄── postMessage ───  _simlab bridge (JS)
                  services, actions, params                         rclpy (our package)
ros/so101 …       sim-side controllers         ── SAB inbox ───►    generated message pkgs
ros/clock.ts      /clock from sim time                              participant's main.py
ros/cli/          `ros2` terminal
python/runtime.ts start/stop worker, console
ui/code-panel.ts  editor, console, terminal
```

### Files

```
src/
  ros/
    graph.ts            bus: node registry, topic routing, service and action endpoints, parameter registry
    messages.ts         load interfaces.json; default-filled messages, validation, YAML/JSON conversion
    clock.ts            sim-time clock; publishes /clock; handles reset (time jumps back)
    controllers/
      joint-state-broadcaster.ts   /joint_states at 50 Hz of sim time
      joint-trajectory.ts          FollowJointTrajectory action + joint_trajectory topic
      parallel-gripper.ts          ParallelGripperCommand action
      sim-services.ts              /sim/reset, /sim/<body>/pose
    config.ts           controller layout from exercise `ros:` section, or defaults
    cli/
      parse.ts          `ros2 …` command line → command object
      commands.ts       each command, run against graph.ts
  python/
    runtime.ts          lazy-load Pyodide in the worker, Run/Stop/interrupt, console stream, isolation check
    worker.ts           worker entry: Pyodide boot, JS bridge module, program runner
    inbox.ts            SharedArrayBuffer ring buffer (page writes, worker waits/reads)
  ui/
    code-panel.ts       tabs: Editor | Console | ROS tools; Run, Stop, Reset to starter, Download .py
    terminal.ts         line editor, history, tab completion, streaming output
python/                 pure-Python sources, packed into vendor/simlab-python.zip at build time
  rclpy/                __init__, node, executors, publisher, subscription, timer, client, service,
                        action/{client,server}, parameter, clock, time, duration, qos, logging, task, exceptions
vendor/ros-interfaces/  .msg/.srv/.action files copied from the Lyrical releases, plus PROVENANCE.md
scripts/
  gen-interfaces.mjs    vendor/ros-interfaces → public/vendor/ros/interfaces.json + Python message packages in the zip
  sync-pyodide.mjs      copy the pinned Pyodide files + numpy wheel into public/vendor/pyodide/
docs/ros-interfaces.yaml  the interface contract
```

Unit boundaries:

- **ros/** knows the `Sim` API and message definitions. It knows nothing
  about Pyodide or the DOM. TypeScript code (the sim controllers, the CLI)
  and Python nodes are equal members of the same graph.
- **python/** moves bytes between the worker and the graph. It knows no
  ROS semantics beyond message framing.
- **rclpy** (Python) knows only the bridge: `publish`, `request`, `wait`.
  All ROS logic for Python nodes (executor, futures, goal handles,
  parameters) lives in Python, as in real `rclpy`.
- **Sim** gains no Python- or ROS-specific methods. Controllers use
  `getJoints`, `setCtrl` and `onStep`, plus three new read-only accessors:
  `getJointVelocities()`, `getActuatorForces()` and `getBodyPose(name)`
  (free bodies only).

### Messages and the bus

- Every message, request, response, goal, feedback and result crosses the
  bridge as JSON with the generated field layout. Python sends with
  `postMessage`. The page writes into the worker's inbox, a ring buffer in
  a SharedArrayBuffer, and calls `Atomics.notify`.
- All traffic goes through `graph.ts`, including Python-to-Python
  messages, so the `ros2` terminal sees everything. Topics, services and
  actions use ROS names and resolve namespaces like real ROS.
- Actions are built on services and topics, as in ROS 2:
  `_action/send_goal`, `_action/cancel_goal`, `_action/get_result`,
  `_action/feedback`, `_action/status`. `ros2 action` works from those
  internal names.
- Parameters use the standard `rcl_interfaces` services
  (`~/list_parameters`, `~/get_parameters`, `~/set_parameters`,
  `~/describe_parameters`), so `ros2 param` works the real way.
- Logging publishes to `/rosout` (`rcl_interfaces/msg/Log`) and to the
  console.
- QoS profiles are accepted and recorded (`ros2 topic info -v` shows them)
  but do not change delivery. Delivery is reliable and in order. A
  subscription's queue holds `depth` messages (default 10) and drops the
  oldest when full, so slow callbacks behave as on real ROS.

### Executor and blocking (Python side)

- `rclpy.spin(node)`, `spin_once` and `spin_until_future_complete` run a
  loop. It waits on the inbox (`Atomics.wait`) until the next timer is due,
  then dispatches subscriptions, timers, service requests, responses,
  goals and feedback in arrival order.
- `time.sleep()` blocks the worker for real (wall) time, as on real ROS.
  Physics keeps running on the page thread.
- `async def` callbacks run as tasks on the executor, as in real `rclpy`:
  `await client.call_async(...)`, `await goal_handle.get_result_async()`.
- Python has no threads in the browser. `MultiThreadedExecutor` and
  callback groups are accepted, but callbacks run one at a time. To make
  the common real-ROS pattern work (a synchronous `client.call()` or
  `send_goal()` inside a callback, using a `ReentrantCallbackGroup`), a
  synchronous call waits for its own response only. It does not run other
  callbacks while it waits. When the same code would deadlock on real ROS
  (a synchronous call inside a callback with a `SingleThreadedExecutor` and
  the default callback group), the console prints a warning explaining
  why.
- Ctrl-C (Stop) raises `KeyboardInterrupt` in Python through Pyodide's
  interrupt buffer. `rclpy` shuts down cleanly on it. If the program has
  not ended 1 s after Stop, the worker is terminated and restarted in the
  background (≈2 s, measured).
- A run reuses the worker when the previous run ended cleanly: `rclpy`
  state is reset and the participant's modules are removed from
  `sys.modules`. After a forced stop, the next run uses the fresh worker.

### Time

- `/clock` (`rosgraph_msgs/msg/Clock`) publishes sim time at every rendered
  frame (≤ 60 Hz).
- `use_sim_time` defaults to **true** for nodes in the browser. So
  `node.get_clock()`, timers and `rate.sleep()` follow sim time: pausing the
  sim pauses them, and a slow laptop that runs physics slower than real
  time slows them equally. On the real arm the parameter is false. The
  code is the same.
- A sim reset sends time back to 0. Timers are re-armed as `rclpy` does on
  a backwards time jump.
- `time.sleep` and `time.time` stay wall time, as on real ROS.

## Interface contract (SO-101)

`docs/ros-interfaces.yaml` is the source of truth. Its v1 content:

| Name | Kind / type | Notes |
|---|---|---|
| `/joint_states` | topic `sensor_msgs/msg/JointState` | 50 Hz (sim time). All 6 joints, position (rad), velocity (rad/s), effort (actuator force). |
| `/arm_controller/follow_joint_trajectory` | action `control_msgs/action/FollowJointTrajectory` | Joints `shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll`. |
| `/arm_controller/joint_trajectory` | topic `trajectory_msgs/msg/JointTrajectory` | Same controller, no feedback. |
| `/gripper_controller/gripper_cmd` | action `control_msgs/action/ParallelGripperCommand` | Lyrical's gripper action: `command` is a `JointState` with `name: [gripper]`, `position: [rad]`. |
| `/clock` | topic `rosgraph_msgs/msg/Clock` | **Sim only.** |
| `/sim/reset` | service `std_srvs/srv/Trigger` | **Sim only.** Same as the Reset button; aborts active goals. |
| `/sim/<body>/pose` | topic `geometry_msgs/msg/PoseStamped` | **Sim only.** 30 Hz for each free body (e.g. the cube), frame `world`. |
| `/rosout` | topic `rcl_interfaces/msg/Log` | Standard. |

Joint names are identical in the MuJoCo model (Menagerie), in LeRobot's
motor names and in ROS messages.

Controller behaviour follows the Lyrical controllers' documented defaults:

- **Trajectory controller:**
  - Spline interpolation: linear with positions only, cubic with velocities,
    quintic with accelerations.
  - Goals must name all 5 joints (`allow_partial_joints_goal: false`). A new
    goal replaces the active one (`allow_trajectory_replacement: true`).
  - Feedback is sent at 20 Hz (`action_monitor_rate`).
  - Tolerances use the controller's defaults: `stopped_velocity_tolerance`
    0.01, `goal_time` 10 s, and per-joint path and goal tolerances of 0
    (meaning not checked). Exercises can set these parameters with
    `ros2 param set`.
  - Error codes come from the action definition: `INVALID_GOAL`,
    `INVALID_JOINTS`, `PATH_TOLERANCE_VIOLATED`, `GOAL_TOLERANCE_VIOLATED`.
  - Cancel holds the current position.
  - The controller writes position setpoints through `Sim.setCtrl`.
- **Gripper controller:**
  - Moves the `gripper` joint to the commanded position at up to
    `max_velocity`.
  - `reached_goal` uses a goal tolerance of 0.01.
  - Stall detection uses a velocity below 0.001 for 1.0 s.
  - Our controller sets `allow_stalling: true`, so closing on the cube
    succeeds with `stalled: true`. The real-arm node uses the same setting.
- **Other robots and scenes:**
  - `/joint_states` covers every named joint, and one `arm_controller`
    covers all position actuators.
  - An exercise can regroup or rename controllers in its `ros:` section.
- **While a Python program runs,** the sliders become read-only readouts
  labelled "Python is driving the arm". They become controls again when
  the program ends.

## Participant interface

- **Code area** below the instructions, with tabs **Editor**,
  **Console** and **ROS tools**, plus buttons **Run**, **Stop**, **Reset to
  starter** and **Download .py**. It opens automatically for exercises
  with `python:`. Other scenes have a **Code** toggle.
- **Editor:** CodeMirror 6, Python highlighting, line numbers. The line of
  the error is highlighted when a run fails.
- **Console:**
  - Shows `stdout`/`stderr` and log lines in real ROS format
    (`[INFO] [1712.345] [waver]: …`), coloured by severity.
  - Shows tracebacks trimmed to the participant's own files.
- **ROS tools:** a terminal with real `ros2` syntax. Arguments are YAML,
  as in the real CLI (`"{data: true}"`). Tab completes command and ROS
  names. Up/Down recalls history. Ctrl-C stops a streaming command (not
  the Python program). Supported commands:
  - `ros2 node list | info <node>`
  - `ros2 topic list [-t] | echo <topic> [--once] | hz <topic> | info <topic> [-v] | pub --once <topic> <type> <yaml> | type <topic>`
  - `ros2 service list [-t] | type <srv> | call <srv> <type> <yaml>`
  - `ros2 action list [-t] | info <action> | send_goal <action> <type> <yaml> [--feedback]`
  - `ros2 param list [<node>] | get <node> <name> | set <node> <name> <value>`
  - `ros2 interface show <type>`

  Anything else prints "not available in the browser" plus the list above.
- **Saving:**
  - Code autosaves in the browser per exercise. This is a per-viewer
    convenience and can be lost.
  - **Download .py** gives participants a copy.
  - **Reset to starter** restores the exercise's code.
- **Copy to editor:** fenced `python` blocks in the instructions get a
  button that replaces the editor's content (with an undo).

## Exercise format additions

```yaml
python:
  starter: main.py         # opened in the editor; must exist in the exercise folder
  files: [helpers.py]      # optional; importable modules, read-only in v1
ros:                       # optional; only to change the default controller layout
  controllers:
    arm_controller: [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll]
    gripper_controller: { gripper: gripper }
```

- Validation errors for these keys point to the line in `exercise.md`,
  like Part 1's errors.
- `index.json` gains `python: true` for exercises that have Python. Boot
  then preloads Pyodide in the background.
- **Starter exercises** (all on the SO-101):
  - `03-first-node`: subscribe to `/joint_states`, log a joint, publish to
    `/arm_controller/joint_trajectory`.
  - `04-services`: call `/sim/reset`, then write a service server and
    call it from the terminal.
  - `05-actions`: wave the arm with `FollowJointTrajectory`, print
    feedback, cancel a goal, close the gripper on the cube.
  - `06-params-timers`: a timer-driven node whose wave speed is a
    parameter, changed live with `ros2 param set`.

## Loading, offline and hosting

- **Pyodide loads in the worker from `vendor/pyodide/`.** Our `rclpy`
  zip and `interfaces.json` are unpacked into the worker's file system.
  numpy loads on first import.
- **The offline cache** includes all of these once Python has loaded. The
  existing service worker warm step adds their URLs.
- **Cross-origin isolation:**
  - The service worker adds the two headers.
  - At boot, if the page is controlled by the service worker but not yet
    isolated, it reloads once (guarded so it never loops).
  - If the page still is not isolated (plain HTTP, very old browsers), the
    simulator works normally and the Code area explains that Python needs
    a secure (HTTPS) page.
  - `vite dev` and `vite preview` send the headers themselves, so
    development and Playwright tests are isolated without the service
    worker.
- **Consequence of isolation:** exercise instructions cannot show images
  hosted on other websites (unless those sites send
  `Cross-Origin-Resource-Policy`). Exercise images belong in the exercise
  folder anyway. The validator warns about external image URLs.
- **Hosting note for e-yantra.org** (copied into the README):
  - Serve over HTTPS.
  - Send `Cross-Origin-Opener-Policy: same-origin` and
    `Cross-Origin-Embedder-Policy: require-corp` on all app files.
  - Serve `.wasm` as `application/wasm`.
  - Enable gzip or brotli for `.wasm`, `.js` and `.json`.
  - The app works from a subdomain or a sub-path.

## Error handling

| Situation | What the participant sees |
|---|---|
| Python syntax or runtime error | Traceback in the console, trimmed to their files; error line highlighted |
| Unknown message type or wrong field | `TypeError` naming the type, the field and the valid fields |
| Publishing to a topic with a different type than existing publishers | Error, as in real ROS (the `ros2 topic info` output shows both) |
| Goal with wrong joint names / missing joints | Goal rejected or aborted with `INVALID_JOINTS` and an explanation, as the real controller does |
| Program still running after Stop + 1 s | "Python was stopped forcibly" in the console; worker restarted |
| Pyodide fails to download | Banner in the Code area with the URL and a Retry button; simulator unaffected |
| Not cross-origin isolated | Code area explains why Python is unavailable; simulator unaffected |
| Sim becomes unstable (Part 1 behaviour) | Existing banner. Active goals are aborted. `/clock` jumps back after reset. |

## Testing

- **`rclpy` library:** tested in Pyodide under Node through Vitest, in the
  same Python the browser uses, with the bridge replaced by an in-memory
  graph. Covers:
  - publish/subscribe and queue depth;
  - timers on sim time, including pause and time jumps;
  - services (sync and async);
  - actions (accept, reject, feedback, cancel, result, preemption);
  - parameters and their callbacks;
  - logging;
  - the executor's blocking waits;
  - the deadlock warning;
  - `KeyboardInterrupt` handling.
- **Generated messages:** every vendored definition generates. Defaults,
  constants and nested types round-trip through JSON, checked against
  fixtures taken from the official definitions.
- **TypeScript:**
  - `graph.ts` routing and namespaces;
  - controllers on a real `Sim` with the SO-101: a trajectory is followed
    within tolerance, cancel holds position, the gripper stalls on the
    cube with `stalled: true`, error codes are correct;
  - `/clock` and reset;
  - the `ros2` command parser and each command's output format.
- **Contract test:** loading each SO-101 exercise exposes exactly the
  names and types in `docs/ros-interfaces.yaml`.
- **Exercise checks** (extends `tests/exercises/`): every exercise's
  starter code runs headless in Pyodide against the real sim for 5 s of
  sim time without errors.
- **Browser (Playwright):** run in Chrome and Firefox, and in WebKit once
  its system dependency is installed. Covers:
  - Run makes the arm move;
  - an action's feedback appears in the console;
  - `ros2 topic echo /joint_states --once` prints a message;
  - Stop ends `while True: pass` within 1.5 s;
  - the page reloads into isolation through the service worker on a
    server without headers;
  - a Python exercise runs offline after the first visit.
- **Manual before release:** Safari on macOS and iOS against the staging
  site.

## Out of scope for this version

- TF frames (`/tf`, `tf2_ros`);
- auto-graded checks;
- launch files, colcon packages, multiple programs at once;
- real QoS behaviour;
- `ros2 bag`;
- `controller_state` topics.
- The real-arm ROS 2 node over LeRobot: next spec, built on
  `docs/ros-interfaces.yaml`.
- The optional "real ROS 2 in Docker" track (rosbridge or
  `mujoco_ros2_control`).
- Editing extra files (`python.files`) in the browser: they are read-only
  in v1.

## Amendment (2026-10-16): bottom dock, pop-out windows, build order

Decided with the user after Plan 2a:

- **Build order:** the Code area (editor, console, `ros2` terminal) is built
  before Python. Until the Python plan lands, **Run** and **Stop** are shown
  but disabled, with the tooltip "Running Python comes in the next update".
  Everything else in the Code area works.
- **Layout: bottom dock, not the side panel.** The Code area sits under the
  3D view and is as wide as the 3D view.
  - Drag the divider to resize it, or double-click the divider to collapse
    it to its tab bar. The height is remembered per browser; whether it
    starts open follows the exercise (below).
  - Instructions and sliders stay in the side panel.
  - On narrow screens (≤ 800 px) the dock stacks under the 3D view, above
    the panel.
  - The dock starts open for exercises with `python:` and collapsed for
    the others.
- **Console:** besides program output (Python plan), it shows `/rosout`
  logs from every node in ROS format (`[WARN] [12.340] [arm_controller]:
  …`), so a rejected goal explains itself.
- **Pop-out windows:** the Code area and the 3D view each have a
  **Pop out** button that moves them into their own browser window, for
  example the 3D view on a projector and the code on the laptop.
  - **What moves:** the page does not reload and nothing is lost. The same
    simulator, editor text, undo history, terminal history and console
    move to the new window.
  - **Bringing it back:** closing the pop-out window, or pressing its
    **Dock** button, brings the content back. Where the content was, a bar
    says it is in its own window and offers **Bring back**.
  - **Main window closing:** closing or reloading the main window closes
    its pop-outs.
  - **Animation loop:** the animation (physics + rendering) loop runs from
    whichever window shows the 3D view. Browsers pause animation in
    minimized windows, so minimizing the main window does not stop a
    popped-out simulation.
  - **Blocked pop-ups:** if the browser blocks the pop-up, the error banner
    says so ("allow pop-ups for this site") and nothing moves.
  - **Verified:** a throwaway check on 2026-10-16 confirmed this in Chrome
    and Firefox. A live three.js canvas moved into a popup and back keeps
    its WebGL context, renders at 60 fps from the main page's loop, and
    OrbitControls work inside the popup.

## Amendment (2026-10-17): VS Code-style workbench

This replaces the bottom-dock layout of the 2026-10-16 amendment. That
amendment's pop-out rules still apply.

```
+-----------+-------------------------------------+-------------------------+
| EXPLORER «| [Instructions] [main.py ×]  ▶Run ■ ⧉ |  3D view            [⧉] |
| EXERCISES |  (rendered exercise.md, or a file)  |                         |
| FILES     +=====================================+=========================+
|           | TERMINAL     [Logs ✓] [Clear]   [⧉] | JOINTS (sliders, Reset) |
+-----------+-------------------------------------+-------------------------+
```

- **Explorer (left):** it collapses to a thin strip with « and reopens with ».
  - **EXERCISES:** every published exercise, plus any dropped scene
    ("Custom: name"), with the current one highlighted. It replaces the
    dropdown, and Open .zip / Open folder move here.
  - **FILES:** the current exercise's text files: `exercise.md`, the
    `python:` files, the scene and other `.xml`/`.yaml`/`.md` files. The starter opens as an editable, autosaved tab. Every other file, including
    `python: files`, opens read-only (as in v1), and `exercise.md` opens the
    Instructions tab. Meshes and images
    are not listed.
- **Middle top, editor group:**
  - **Instructions tab:** the exercise's Markdown rendered like a README
    preview. It is always present and opens first on every exercise. Its
    "Copy to editor" buttons put code into the starter file.
  - **File tabs:** one closable tab per open file. Python exercises open
    their starter as a second tab.
  - **Toolbar:** ▶ Run / ■ Stop (disabled until Python), Reset to starter
    and Download .py (for editable Python tabs), and ⧉ Pop out.
  - **No Python:** exercises without Python have only the Instructions tab.
    The scratch editor is gone.
- **Middle bottom: one Terminal panel** with ROS logs, program output (Python
  plan) and `ros2` commands, plus the `$` prompt. The Console tab is merged
  into it.
  - **Logs** hides or shows log lines.
  - **Clear** and **⧉ Pop out**.
- **Right:** the 3D view on top, with its own ⧉ Pop out, and the **Joints**
  panel below (sliders, angle boxes, Reset, Pause). The exercise title moves
  to the top bar.
- **Dividers:** every divider is draggable. The Explorer, Terminal and Joints
  collapse with a double-click, and the sizes and collapsed states are
  remembered per browser.
- **Pop-outs:** three separate ones (editor group, terminal, 3D view). While
  one is out its slot becomes the "…is in its own window · Bring back" bar,
  and its neighbour takes the space.
- **Error banner and loading card:** they float over the whole workbench, so
  they stay visible whichever panes are popped out.
- **Narrow screens (≤ 900 px):** one column (3D and Joints, then editor and
  terminal). The Explorer becomes a slide-over opened with ☰.
- **Not included:** VS Code keyboard shortcuts (in browsers, Ctrl+B and
  Ctrl+J open bookmarks and downloads), and XML syntax highlighting.
