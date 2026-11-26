# Writing exercises for e-Yugma Playground

This guide is for anyone preparing exercises for the workshop. An exercise is a
folder with a Markdown file and a MuJoCo scene; no app code changes are
needed. Copy an existing exercise, change it, check it in the browser, and run
the tests.

- [Quick start](#quick-start)
- [What participants see](#what-participants-see)
- [Folder layout](#folder-layout)
- [exercise.md reference](#exercisemd-reference)
- [Writing the instructions](#writing-the-instructions)
- [Scenes (MJCF)](#scenes-mjcf)
- [ROS 2 in exercises](#ros-2-in-exercises)
- [Python exercises](#python-exercises)
- [C exercises (firmware)](#c-exercises-firmware)
- [Testing an exercise](#testing-an-exercise)
- [Publishing](#publishing)
- [Common errors](#common-errors)
- [Checklist](#checklist)

## Quick start

1. Copy the SO-101 template, which works as is (a test keeps it that way),
   or the published exercise closest to yours:

   ```bash
   cp -r playground/docs/templates/so101-exercise playground/exercises/lerobot-so101/07-stack-two-cubes
   ```

2. Edit `lerobot-so101/07-stack-two-cubes/exercise.md` (title, instructions) and
   `scene.xml` (what is in the world).
3. Try it without publishing: in the running app, use **Open** → **Folder** in the
   Explorer and pick the folder, or drag it onto the page. If `npm run dev` is
   already running, run `npm run index` (or restart it) so the new folder also
   appears in the Explorer and at `?exercise=lerobot-so101/07-stack-two-cubes`.
4. Run `npm test && npx playwright test`. They compile every exercise, check
   that it holds still, and run its Python starter. CI runs no tests, so this is
   the only check before a pull request.
5. Commit. The Explorer lists the new exercise automatically.

## What participants see

```
EXPLORER «  | [Instructions] [main.py ×]  Run Stop … |  3D view      [Undock]
 EXERCISES  |  your exercise.md, rendered           |
 [Open]     +---------------------------------------+------------------------
 FILES      | TERMINAL   [Logs ✓] [Clear] [Undock]  | CONTROLS pad, sliders
```

- **Explorer (left):** EXERCISES lists every published exercise by its
  `title`, in one collapsible group per theme folder (LeRobot SO-101, Hola
  the Explorer, Khoj-o-Drone, PacBot; see [Folder layout](#folder-layout)).
  FILES lists the current exercise's files.
  Clicking a file opens it; only the Python starter can be edited.
- **Instructions tab:** your Markdown, rendered. It opens first on every
  exercise.
- **Editor tabs:** the Python starter (`main.py`) for Python exercises, and
  any file opened from FILES.
- **Terminal:** ROS 2 log lines and a prompt that accepts real `ros2`
  commands (`ros2 topic list`, `ros2 topic echo /joint_states`, …).
- **3D view and Controls:** the simulation; the exercise's manual-control
  pad, if it has one; one line per actuator (−, slider, +, number box); and
  Restart / Pause.

## Folder layout

```
playground/exercises/
  lerobot-so101/               <- a theme folder: one group in the Explorer
    theme.yaml                 <- title: LeRobot SO-101, order: 1
    07-stack-two-cubes/        <- id lerobot-so101/07-stack-two-cubes (?exercise=lerobot-so101/07-stack-two-cubes)
      exercise.md              <- settings + instructions (required)
      scene.xml                <- the MuJoCo scene (required)
      main.py                  <- Python starter (Python exercises only)
      helpers.py               <- extra modules participants can import (optional, read-only)
      diagram.png              <- images used in the instructions (optional)
  hola-the-explorer/           <- Hola the Explorer
  khoj-o-drone/                <- Khoj-o-Drone
  pacbot/                      <- PacBot
playground/robots/                 <- models and meshes shared by a theme's exercises (so101, hola, khojo, pacbot)
```

- **Themes:** each theme is a folder with a `theme.yaml` giving the group's
  `title` and its `order` in the Explorer. A new theme is a new folder; no
  code changes. A folder without `theme.yaml` is skipped without a warning, so
  its exercises don't appear.
- **The exercise id is `theme/exercise`**, the two folder names. Each may use
  letters, digits, `-` and `_`, must start with a letter or digit, and can be
  at most 64 characters.
- **Order:** inside a theme the Explorer sorts by folder name, so number
  folders to set the order (`01-…`, `1a-…`).
- **Paths:** `files:` paths are relative to the exercise folder, so shared
  models are three levels up: `../../../robots/so101/so101.xml`.
- **Linking:** `?exercise=<id>` opens an exercise directly, e.g. on a slide
  or a QR code. Old links that name only the exercise folder
  (`?exercise=02-helping-hand`) still work while the name is unique.

## exercise.md reference

`exercise.md` has a YAML front matter block between `---` lines (settings),
then Markdown (instructions).

```markdown
---
title: Stack Two Cubes                  # required: shown in the Explorer and the top bar (this block works as is)
scene: scene.xml                        # required: the MJCF file to load
files:                                  # what the scene needs: path in the scene -> where to get it
  scene.xml: scene.xml
  so101.xml: ../../../robots/so101/so101.xml
  so101_tabletop.xml: ../../../robots/tabletop/so101_tabletop.xml
  textures/wood.png: ../../../robots/tabletop/textures/wood.png
  assets/: ../../../robots/so101/assets/   # a trailing / brings a whole folder
controls:
  units: deg                            # deg (default) or rad, for sliders, boxes, `initial` and pose angles
  hide: [gripper]                       # actuators without a control
  labels: { shoulder_pan: "Base (pan)" }
  input: both                           # sliders | boxes | both (default)
  pad: joints                           # optional: joints | drive | omni | quad (manual control, see below)
initial:                                # joint: value (in controls.units), applied on load and Restart
  shoulder_lift: -30
  elbow_flex: 45
  wrist_roll: -90
camera:
  position: [1.1, -1.1, 0.7]            # MuJoCo world coordinates (z up); both or neither
  target: [0.2, 0, -0.2]
  follow: red_cube                      # optional: keep this body centred as it moves
  inset: wrist_cam                      # optional: show this MuJoCo <camera> in a corner
  # view: wrist_cam                     # optional: look through this MuJoCo <camera> instead of orbiting
# grid: { cell: 0.22, from: [-0.11, -0.11], to: [3.19, 3.19] }  # optional: floor grid on the scene's cells, or false
python:                                 # Python exercises only
  starter: main.py                      # opened in the editor; editable and autosaved
  files: [helpers.py]                   # importable modules, read-only
ros:                                    # optional: only to change the default controllers
  controllers:
    arm_controller: [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll]
    gripper_controller: { gripper: gripper }
---

## Goal
...
```

| Key | Required | What it does |
|---|---|---|
| `title` | yes | The exercise name in the Explorer, top bar and browser tab. |
| `scene` | yes | Path (inside the exercise) of the MJCF file to load. It is fetched automatically even if `files:` doesn't list it. |
| `files` | no | Every other file the scene needs. The key is the path the scene uses (e.g. `<include file="so101.xml"/>`); the value is where to get it, relative to the exercise folder. A key ending in `/` brings a whole folder; that only works for folders under `playground/robots/`, which have a `files.json` listing. |
| `controls.units` | no | `deg` (default) or `rad`, for the Joints panel, `initial` and the pose readout's angles. The values are converted as angles, so use `rad` for any actuator that is not an angle (thrust in N, wheel speed in rad/s): the panel then shows the actuator's own numbers. |
| `controls.hide` | no | Actuator names that get no control. |
| `controls.labels` | no | A friendlier name for each actuator. |
| `controls.input` | no | `both` (slider and number box, default), `sliders`, or `boxes`. Use `boxes` when participants must type exact angles (e.g. forward kinematics). |
| `controls.pad` | no | Manual control from the keyboard and an on-screen pad: `drive`, `omni`, `quad`, `joints` or `duck` (see [Manual control](#manual-control)). `{ type: drive, speed: 8 }` sets the wheel speed. Left out: sliders only. |
| `initial` | no | The starting pose, joint by joint. Also used by Restart and `/sim/reset`. |
| `keyframe` | no | The name of a `<key>` in the scene. Every load and Restart starts from it, free bodies included (a walking robot starts on its feet); `initial` applies on top. |
| `brain` | no | A robot driven by its own trained policies (see [Robots with a brain](#robots-with-a-brain)). |
| `camera.position`, `camera.target` | no | Where the orbit camera starts. Without them the camera frames the whole model. |
| `camera.follow` | no | A body the orbit camera stays centred on (e.g. a drone that climbs out of a fixed frame). Participants can still orbit and zoom. |
| `camera.view` | no | A MuJoCo `<camera>` to look through from the start, e.g. the theme's overhead camera. |
| `camera.inset` | no | A MuJoCo `<camera>` whose image is shown in the bottom-right corner, e.g. a body-mounted camera. |
| `grid` | no | The floor grid. `{ cell, from, to }` draws a line every `cell` metres from corner `from` to corner `to` (x, y), e.g. on a maze's walls; `false` hides it. Left out: a 4 m grid of 0.1 m squares round the origin. |
| `python.starter` | Python only | The `.py` file opened in the editor. |
| `python.files` | no | More `.py` files participants can import. They are shown read-only. |
| `ros.controllers` | no | Replaces the default controller layout (see [ROS 2 in exercises](#ros-2-in-exercises)). |

Participants can change the view and inset at any time from the pickers at the
top left of the 3D view, which list the orbit camera, **Follow** for each free
body, and every MuJoCo `<camera>` in the scene (fixed or mounted on a body).

Under the joint controls the panel shows **readouts**, with no setting needed:

- **POSE** — every body with a free joint: x, y, z in metres and roll, pitch,
  yaw. These are the same numbers `/sim/<body>/pose` publishes.
- **SENSORS** — every MuJoCo `<sensor>` in the scene (rangefinder, gyro,
  accelerometer, …) with its unit. A rangefinder whose ray hits nothing reads
  **no hit**.

### Manual control

`controls.pad` lets participants drive the robot by hand: to explore the
task, or for you to walk through the theme. Leave it out where only code
should drive. While a program runs, manual control is off; it comes back
when the program stops.

| `pad:` | For | Keys | Also |
|---|---|---|---|
| `drive` | Two-wheeled robots (PacBot) | W/S or ↑/↓ drive, A/D or ←/→ turn | A joystick to drag |
| `omni` | Omni-wheeled robots (HolA) | W/S forward/back, A/D sideways, Q/E or ←/→ turn | 1, 2, 3… pick a robot when there are several |
| `quad` | Quadcopters (Khojo) | W/S/A/D tilt, ↑/↓ climb, ←/→ turn | It holds itself level and brakes when keys are released |
| `joints` | Arms (SO-101) | Q/A, W/S, E/D, R/F, T/G, Y/H move the joints in order | The keys are shown next to each joint |
| `duck` | The Microduck (needs a `brain`) | WASD left stick, arrows right stick, I/J/K/L D-pad, R = A, G = B, Enter = Start, hold Backspace = Select | A real gamepad works too, with the robot's own mapping |

On every pad Shift goes faster and Space stops. Keys typed in the editor or
the terminal are never taken. On touch devices the keys are thumb-sized and
the shortcut chips are hidden (the glyphs say enough). The pad reads the
robot from the scene:

- **drive and omni** drive every velocity actuator (`<velocity>`) on a robot
  with a free joint. Their sliders are replaced by the pad. Without `speed`
  the wheels turn at half their `ctrlrange`, and Shift gives the full range.
- **quad** needs four thrust motors on sites (`<motor site=…>`) on a body with
  a free joint, as in Khojo's model.
- A scene that does not fit its pad shows why above the sliders.

### Robots with a brain

Some robots walk with neural networks trained by reinforcement learning. The
Microduck is the first: its published policies run in the browser (with
onnxruntime-web) and drive its servos 50 times a second of simulation time.

```yaml
keyframe: STAND                          # required with a brain: the pose its policies call home
controls:
  pad: duck
brain:
  type: microduck
  policies:                              # slot: policy file, mapped under files: like any other file
    walk: policies/velstand.onnx         # required
    sitstand: policies/alpha_sitstand.onnx
    ground_pick: policies/alpha_ground_pick.onnx
    # stand: policies/alpha_stand.onnx   # optional: used when the walking command is below 0.05
```

Copy the `files:` block and the two-line `scene.xml` of
`playground/exercises/microduck/01-microduck/`. The scene must keep the 0.005 s
timestep the policies were trained at. Every policy is checked when the
exercise opens: its input and output sizes, the observation layout and joint
order its file names, its home pose against the keyframe, and a test run that
must give finite actions. A policy that fails is reported at its line, so a
policy a participant trained can be dropped in and tried.

The `duck` pad follows the real robot's gamepad: Start turns the policy on and
off (hold 1.5 s for the home pose), the D-pad picks what the sticks do (move,
head, head + move, body + head), A sits or stands, B picks from the ground.
The duck's meshes are CC BY-NC-SA 4.0 (non-commercial); see
`playground/robots/microduck/PROVENANCE.md`.

Mistakes are reported with the line number in `exercise.md`, e.g.
`line 7: initial.elbow is not a joint in this scene (joints: shoulder_pan, …)`.
Unknown keys are errors too, which catches typos.

## Writing the instructions

Everything after the front matter is Markdown, shown in the Instructions tab.

- **Structure:** start with `## Goal`, then numbered steps (`## Try this`).
  Short sentences, one action per step.
- **Bold names:** refer to the Joints panel by its labels (**Base (pan)**) and
  to buttons by their names (**Restart**, **Open**).
- **Images:** put them in the exercise folder and use relative paths:
  `![top view](top-view.png)`. Images from other websites will stop
  showing when Python arrives: the page then runs in cross-origin isolation,
  which blocks them. Keep images in the folder.
- **Links:** `http(s)://` and `mailto:` links work and open in a new tab. Other
  schemes are dropped.
- **HTML:** raw HTML is shown as text, never run, because participants can
  load exercises shared by others.
- **Python code blocks** (` ```python `) get a **Copy** button
  in Python exercises, which replaces the starter's text with the block
  (participants can undo it with Ctrl+Z). Use it for "start from this"
  snippets.
- **Terminal commands:** use plain code blocks (` ```bash `) for commands to
  type into the terminal, e.g. `ros2 topic echo /joint_states --once`.
- **Tips:** blockquotes work well for hints, e.g.
  `> Drag to orbit the camera, scroll to zoom, right-drag to pan.`

## Scenes (MJCF)

Most exercises include the shared SO-101 and add a world around it:

```xml
<mujoco model="scene">
  <include file="so101.xml"/>
  <worldbody>
    <light pos="0 0 3.5" dir="0 0 -1" directional="true"/>
    <geom name="floor" type="plane" size="0 0 0.05"/>
    <body name="cube" pos="0.22 0 0.04">
      <freejoint name="cube"/>
      <geom type="box" size="0.02 0.02 0.02" rgba="0.9 0.2 0.2 1" mass="0.05"/>
    </body>
  </worldbody>
</mujoco>
```

- **Units:** a scene that includes `so101.xml` is in **radians**: that file
  sets `<compiler angle="radian"/>` for the whole scene. Write
  `euler="0 0 1.5708"`, not `euler="0 0 90"` (that would be 90 rad). MJCF's
  own default, degrees, applies only to scenes without the SO-101. Lengths are
  metres and the z axis points up.
- **Start pose:** `<keyframe>`s are ignored. The start pose (also used by
  Restart and `/sim/reset`) comes from `initial` in the front matter; joints it
  doesn't list start at 0. Keep `wrist_roll: -90` as the SO-101 exercises do.
- **Names matter.** Name joints, actuators and movable objects. Unnamed ones
  get names like `joint_3`, and a free body without a name gets no ROS pose
  topic.
- **Movable objects:** give them a `<freejoint/>`. Each named free body is
  published on `/sim/<body>/pose`, so Python code can find the cube. Keep the
  default collision settings: objects with `contype="2" conaffinity="1"` (as in
  Menagerie's box scene) pass through each other.
- **Joints a controller should drive** need a `<position>` actuator (a
  servo). Motors (`<motor>`) are not driven by the ROS controllers.
- **Drawn vs. physics-only:**
  - **Drawn:** geom and material colours, 2D textures on meshes that have
    texture coordinates, and 2D textures on finite planes, tiled as MuJoCo
    tiles them.
  - **Not drawn yet:** skyboxes, textures on infinite planes (size 0) and on
    boxes, height fields and sites. They still take part in the physics.
  - **Geom groups:** only groups 0–2 are drawn; groups 3 and above (collision
    geoms) are physics-only.
- **Stability:** `npm test` checks that the scene holds its `initial` pose for
  2 s. If the arm sags or the scene explodes, check masses, contacts and the
  `initial` pose (start objects slightly above surfaces, not inside them).
- **Size:** keep extra meshes small. Everything is downloaded by every
  participant, and meshes under `playground/robots/` are published gzipped
  automatically.

## ROS 2 in exercises

Every exercise runs a small ROS 2 graph in the browser, with the same names as
the real SO-101 setup (ROS 2 Lyrical). Participants use them from the
terminal and from Python (rclpy).

| Name | Type | Notes |
|---|---|---|
| `/joint_states` | topic `sensor_msgs/msg/JointState` | 50 Hz, all joints, radians |
| `/arm_controller/follow_joint_trajectory` | action `control_msgs/action/FollowJointTrajectory` | the 5 arm joints |
| `/arm_controller/joint_trajectory` | topic `trajectory_msgs/msg/JointTrajectory` | same controller, no feedback |
| `/gripper_controller/gripper_cmd` | action `control_msgs/action/ParallelGripperCommand` | `command: {name: [gripper], position: [rad]}`; no feedback, as in Lyrical |
| `/rosout` | topic `rcl_interfaces/msg/Log` | log lines, also shown in the terminal |
| `/clock` | topic `rosgraph_msgs/msg/Clock` | **simulator only**: simulation time |
| `/sim/reset` | service `std_srvs/srv/Trigger` | **simulator only**: same as Restart |
| `/sim/<body>/pose` | topic `geometry_msgs/msg/PoseStamped` | **simulator only**: one per named free body, 30 Hz |

The full contract, which the simulator is tested against, is in
[`playground/docs/ros-interfaces.yaml`](ros-interfaces.yaml).

- **Default controllers:** with no `ros:` section, a joint named `gripper` gets
  `gripper_controller`, and every other joint with a position servo goes into
  `arm_controller`. For the SO-101 that is exactly the contract above.
- **Other robots:** a scene without a `gripper` joint gets one
  `arm_controller` over all its servos. Use `ros.controllers` to name or
  group them differently: a list of joints makes a trajectory controller, and
  `{ gripper: <joint> }` makes a gripper controller. Don't use the names
  `simulator` or `joint_state_broadcaster`, or names starting with `_`.
- **Sim-only names:** tell participants when they use `/clock`, `/sim/reset`
  or `/sim/<body>/pose`, because those don't exist on the real arm.
- **Same behaviour as the real controllers** (ros2_controllers 6.10): a goal
  replaced by a newer one ends ABORTED; a trajectory whose last point still
  moves, that carries effort values, or whose start stamp puts it in the past is
  rejected; the gripper action sends no feedback. One deliberate difference: a
  goal with NaN or infinite values is rejected, where ros2_controllers would
  pass it on to the hardware.
- **QoS:** reliability and durability apply as on DDS. A transient-local
  publisher keeps its last `depth` messages for transient-local subscribers that
  join later; an incompatible pair (best-effort publisher, reliable subscriber)
  gets no messages, and both nodes log a warning.

Useful terminal commands to put in instructions:

```bash
ros2 topic list -t
ros2 topic echo /joint_states --once
ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand "{command: {name: [gripper], position: [1.2]}}"
ros2 service call /sim/reset std_srvs/srv/Trigger
ros2 param list /arm_controller
ros2 interface show control_msgs/action/FollowJointTrajectory
```

## Python exercises

Add a `python:` section and a starter file:

```yaml
python:
  starter: main.py
  files: [helpers.py]
```

- **Opening:** the starter opens as the second tab and is **autosaved in the
  participant's browser** per exercise. Changing your published `main.py`
  doesn't overwrite a participant's saved edits; **Reset** (in the editor)
  brings back your version.
- **Extra modules:** files in `python.files` can be imported and are shown
  read-only.
- **Starter style:** write it as standard ROS 2 Python (`rclpy`), the way it
  would run on the real arm. Keep the parts participants should change
  clearly marked, and keep each exercise to one new idea.
- **Running it:** **▶ Run** runs the starter (with the participant's edits)
  in Python in the browser; **■ Stop** ends it (Ctrl-C, then forcibly after
  1 s). Output and ROS logs appear in the terminal; an error shows its
  traceback and marks the line in the editor. While a program runs, the
  joint sliders are read-only.
- **What runs:** standard `rclpy` (ROS 2 Lyrical API): nodes, topics,
  services, actions, parameters, timers, logging. Message types come from
  the official definitions, so `from std_msgs.msg import String` works. In
  the browser, callbacks run one at a time, node clocks follow simulation
  time (`use_sim_time` is true), and `numpy` is available.
- **Real-robot habits:** write floats with a decimal point (`0.0`): like
  real ROS 2, a whole number in a float field is an error. Number arrays in
  messages are `array.array` (fixed-size ones numpy arrays), as rosidl stores
  them, so `msg.position.copy()` fails here as it does on the robot.
- **Code that waits:** the browser has no threads, so some code works here but
  waits forever on the real arm. The terminal warns once for each: a
  synchronous `client.call()` or `send_goal()` outside a callback with nothing
  spinning, or inside a callback with the default executor; `rate.sleep()`;
  and an execute callback that blocks while a cancel arrives. Teach timers,
  `call_async()` with `rclpy.spin_until_future_complete()`, and callbacks that
  return quickly instead.
- **Python needs a secure page:** the live site (HTTPS) and
  `npm run dev`/`preview` are fine; `npm run serve:lan` (plain HTTP) shows
  the simulator but explains that Python is unavailable.

A starter in the expected style (see exercises 03 to 06 for complete ones):

```python
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import JointState


class Watcher(Node):
    def __init__(self):
        super().__init__('watcher')
        self.create_subscription(JointState, '/joint_states', self.on_state, 10)

    def on_state(self, msg):
        # TODO: log the elbow angle in degrees
        pass


def main():
    rclpy.init()
    rclpy.spin(Watcher())


if __name__ == '__main__':
    main()
```

## Arduino exercises (firmware)

A `firmware:` section makes the exercise's program an Arduino sketch for an
emulated board (the Spark, an Arduino UNO on Waveshare's AlphaBot2
base). It cannot be combined with `python:` or `brain:`.

```yaml
scene: scene.xml
files:
  scene.xml: ../../../robots/spark/arenas/line/scene.xml
  arena.json: ../../../robots/spark/arenas/line/scene.json
  floor.png: ../../../robots/spark/arenas/line/floor.png   # the arena's floor image, if it has one
firmware:
  board: spark          # the only board so far
  starter: main.ino           # the sketch, opened in the editor; editable and autosaved
  files: [robot.h, robot.cpp] # more .cpp/.c/.h files compiled with it, read-only (optional)
  arena: arena.json         # floor size and the image the line sensors see
```

- **Scenes:** use an arena from `robots/spark/arenas/` (`line`,
  `oval`, `maze`, `arena`, `line_obstacle`, `empty`). The board needs its body,
  wheels, motors and sensor sites by name; another scene is reported when the
  exercise opens. The motors get no sliders: the program drives them.
- **Starters:** a sketch (`.ino`, built like the Arduino IDE: C++ with
  `#include <Arduino.h>` and prototypes added) with `setup()`/`loop()` and the
  kit's libraries (`TRSensors`, `Adafruit_SSD1306`, `Adafruit_NeoPixel`,
  `Wire`), or `int main(void)` with avr-libc's registers and `ISR()`. Write
  them as for the real robot (pins `#define`d as in Waveshare's demos). Keep
  them compiling without warnings and running as they are, with `TODO`s for
  the participant (`tests/firmware` builds each, the browser tests run each).
- **What participants get:** **Build & Run**, BUILD OUTPUT under the code
  (errors mark the line), and the SERIAL MONITOR under the 3D view (output, a
  line to send, **Restart** as the reset button, and Pause). There is no
  terminal and no controls pane, and nothing shows the sensors: participants
  print what they want to see, as on the real robot. The joystick and IR
  remote are on the keyboard (arrow keys and Enter; 0–9). *Hello Spark* explains how time moves in the
  emulated MCU.
- **The compiler needs a secure page**, like Python.

## MQTT in exercises

The page has its own MQTT broker, so themes that use MQTT (PacBot) run in
the browser without mosquitto.

- **Python:** `import paho.mqtt.client as mqtt` works with paho-mqtt 2.x's
  API. `connect("localhost", 1883)` (any address) reaches the browser's
  broker, so the theme's boilerplates run unchanged as starters.
  `loop_forever()`, `loop()` and `loop_start()` work. With `loop_start()`
  the callbacks run while the program sleeps (`time.sleep`), because
  Python in the browser has no threads: a loop that never sleeps sees no
  messages.
- **Terminal:** `mosquitto_sub -t <topic> [-v] [-C n]` and
  `mosquitto_pub -t <topic> -m <message> [-r]` work next to `ros2`,
  even on pages where Python cannot run. `-h localhost -p 1883` is
  accepted, so commands from the theme's docs can be pasted as they are.
- **Behaves like mosquitto:** retained messages (an empty retained message
  clears one), client ids (a second client with the same id takes over),
  `+` and `#` wildcards, and a client receives its own messages.
- **Limits:** QoS 1 and 2 are accepted but delivered like QoS 0 (nothing
  is lost inside one page). There is no TLS, no accounts and no wills, and
  no connection to an external broker. Retained messages are cleared when
  the exercise changes. If a program falls behind, the oldest of its unread
  messages beyond 1000 are dropped and the terminal says how many.

## Testing an exercise

1. **In the browser:** run `npm run dev` and open
   `http://localhost:5173/?exercise=<id>` (after adding a folder, run
   `npm run index` or restart `npm run dev`), or use **Open** → **Folder** on any running
   copy of the app (including the live site) to try a folder without
   publishing it. Files your `exercise.md` lists that aren't in the folder,
   such as the shared SO-101, are fetched from the app.
2. **Python checks:** `npm test` runs every Python exercise's starter headless
   against the real simulator (SO-101 ones for 5 s of simulation time, in
   `tests/python/exercises.test.ts`; other themes' for 3 s) and fails on an
   exception, on output to stderr, or on an `[ERROR]` log line. A new exercise
   is picked up automatically. If your starter should also move the arm in
   that time, add its id to `MOVES` in `tests/python/exercises.test.ts`.
3. **Walk through it** the way a participant would: read the Instructions,
   do each step, press **Restart**, and try the terminal commands you mention.
4. **Automatic checks:** `npm test` runs the unit tests and, for every
   published exercise, compiles the scene, applies `initial`, and checks the
   arm holds the pose for 2 s with nothing blowing up.
   `tests/exercises/check-exercises.test.ts` is the place to add a check
   specific to your exercise (for example "the cube starts on the table").
5. **Browser tests:** `npx playwright test` (or `npm run test:e2e`) runs the
   browser tests (needs Chrome). Run it with `npm test` before every pull
   request. Before a workshop, also try the exercise on the slowest laptop you
   have, and on Safari and Firefox.

## Publishing

- **Commit the folder** under `playground/exercises/`. `npm run index` (run
  automatically by `dev`, `build` and `test`) regenerates
  `playground/exercises/index.json`, which the Explorer reads.
- **Deploying:** merging to `master` deploys the site. CI runs no tests, so
  run `npm test && npx playwright test` before opening the pull request.
  Deploy **the day before** the workshop: every deploy makes participants
  download the app again once (~10 MB) and refreshes their offline copy.
- **Offline:** after a participant's first visit, every published exercise is
  stored on their laptop. Exercises added after that arrive with the next
  online visit.
- **Sharing without publishing:** zip the folder and share the `.zip`.
  Participants load it with **Open** → **.zip file**. Shared zips can't run HTML or
  scripts; Markdown is rendered safely.

## Common errors

| Message | What to do |
|---|---|
| `line N: … is not a known setting (expected one of: …)` | A typo in a key, or the key is at the wrong indentation level. |
| `line N: initial.<joint> is not a joint in this scene (joints: …)` | Use one of the listed joint names (MJCF names, not labels). |
| `line N: controls.hide: "<name>" is not an actuator in this scene` | `hide` and `labels` take actuator names, which can differ from joint names. |
| `Could not download …/x.xml (HTTP 404)` | A path in `files:` (or `scene:`) is wrong. Paths are relative to the exercise folder. |
| A MuJoCo error such as `XML Error: …` | The scene is invalid. The message names the element; open the scene in MuJoCo's `simulate` to debug. |
| `The simulation became unstable and MuJoCo reset it.` | The scene blew up: objects overlapping at the start, huge forces, or a too-large timestep. |
| `python.starter must be a .py file inside the exercise, e.g. main.py` | `python.starter` must be a relative `.py` path, without `../`. |
| `ros.controllers.<name>: joint "<j>" has no position actuator to drive` | Add a `<position>` actuator for that joint, or leave it out of the controller. |

## Checklist

- [ ] The folder name is numbered and uses only letters, digits, `-` and `_`.
- [ ] `title`, `scene` and `files` are set; `initial` gives a sensible start pose.
- [ ] Joints, actuators and movable objects in the scene have names.
- [ ] The instructions start with a goal and have short numbered steps.
- [ ] Images are in the exercise folder (no images from other websites).
- [ ] Any sim-only ROS names you use (`/clock`, `/sim/…`) are pointed out.
- [ ] Python exercises: `python.starter` exists, and the code is standard `rclpy`.
- [ ] C exercises: the starter builds and runs as it is (`npx playwright test tests/e2e/spark`).
- [ ] You walked through it in the browser and pressed Restart.
- [ ] `npm test && npx playwright test` pass.
