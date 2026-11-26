---
title: Ask the Bot
scene: scene.xml
files:
  scene.xml: scene.xml
  so101.xml: ../../../robots/so101/so101.xml
  so101_tabletop.xml: ../../../robots/tabletop/so101_tabletop.xml
  textures/wood.png: ../../../robots/tabletop/textures/wood.png
  assets/: ../../../robots/so101/assets/
controls:
  pad: joints
  units: deg
  labels:
    shoulder_pan: Base (pan)
    shoulder_lift: Shoulder (lift)
    elbow_flex: Elbow
    wrist_flex: Wrist (flex)
    wrist_roll: Wrist (roll)
    gripper: Gripper
initial:
  shoulder_lift: -30
  elbow_flex: 45
  wrist_roll: -90
camera:
  position: [1.1, -1.1, 0.7]
  target: [0.2, 0, -0.2]
python:
  starter: main.py
---

## Goal

Topics are chatter — nobody replies. When your bot needs an *answer*, it
uses a **service**: ask, and get a response back. Today the bot calls one
service (`/sim/reset` — "put the blocks back") and learns to answer
questions of its own.

## Run it

1. Move a slider so the arm leaves its start pose, then press **▶ Run**.
   The node calls `/sim/reset`: the arm jumps back to its start pose, the
   blocks line up again, and the terminal shows the reply:
   ```
   [INFO] [0.000000000] [service_node]: /sim/reset answered: success=True, message="Simulation reset"
   [INFO] [0.000000000] [service_node]: Serving /add_two_ints. Call it from the terminal.
   ```
2. The node now serves `add_two_ints`. Call it from the terminal:
   ```
   ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts "{a: 2, b: 3}"
   ```
   The response appears in the terminal, and the node logs the sum:
   ```
   requester: making request: example_interfaces.srv.AddTwoInts_Request(a=2, b=3)

   response:
   example_interfaces.srv.AddTwoInts_Response(sum=5)
   ```
   ```
   [INFO] [...] [service_node]: 2 + 3 = 5
   ```

## How it works

- **The client.**
  - `create_client(Trigger, '/sim/reset')` creates it, and
    `wait_for_service()` waits until a server is there.
  - `call_async()` sends the request and returns a *future*.
  - `rclpy.spin_until_future_complete(node, future)` keeps the node
    working until the answer arrives.
- **The server.**
  - `create_service(AddTwoInts, 'add_two_ints', callback)` creates it.
  - The callback receives a request and an empty response. It fills in
    the response and returns it.

## Try this

1. `ros2 service list -t` shows your service next to `/sim/reset`.
2. `ros2 interface show example_interfaces/srv/AddTwoInts` shows the
   request above the `---` and the response below it.
3. ROS 2 comes with ready-made service types. `ros2 interface package
   std_srvs` lists them: `Empty`, `SetBool` and `Trigger`. Then `ros2
   interface show std_srvs/srv/SetBool` shows a `bool data` request and a
   `success` and `message` response.
4. Knock the arm about with the sliders, then call the reset service from
   the terminal — no Python needed:
   ```
   ros2 service call /sim/reset std_srvs/srv/Trigger
   ```
   The arm and the blocks return to their start pose. Your cleanup code
   will call this between attempts.
5. Add a `std_srvs/srv/Trigger` service called `hello`. It should log a
   greeting and return `success=True` with a message. Call it from the
   terminal.
6. Delete the `return response` line and call `add_two_ints` again. Read
   the error in the terminal.
7. **Stretch:** add a `std_srvs/srv/SetBool` service called `gripper`:
   `data: true` opens the gripper and `false` closes it. In the callback,
   send a gripper goal with an action client, as in session 6
   (`send_goal_async`, `position: [1.0]` or `[0.0]`), and return
   `success=True` straight away. Then call it from the terminal:
   ```
   ros2 service call /gripper std_srvs/srv/SetBool "{data: true}"
   ```

> `/sim/reset` exists only in the simulator. The real arm has no such
> service.

---

*Scene: [lerobot/so101-tabletop-mujoco](https://huggingface.co/lerobot/so101-tabletop-mujoco)
(Hugging Face, Apache-2.0), used with minimal changes — see
`playground/robots/tabletop/PROVENANCE.md`.*
