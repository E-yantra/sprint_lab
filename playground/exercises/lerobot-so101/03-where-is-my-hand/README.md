# LeRobot SO-101 03: Where Is My Hand

## Overview
Exercise starter for the SO-101 arm series. Forward kinematics: joint angles to
gripper palm position. Once a second the node computes where the palm is from the
joint angles and how far that is from the red block, so students can drive the
arm with sliders and watch the numbers follow.

The planar chain geometry is given as constants measured from the CAD; the
kinematics itself is implemented in `palm_position()`.

## Interface
- `rotate(p, about, angle)` -> point `p` rotated about `about` by `angle` radians `[main.py:rotate]`
- `palm_position(joints)` -> `(x, y, z)` palm position in metres from a dict of joint angles `[main.py:palm_position]`
- `HandKnower` — node `hand_knower`; `on_joints`, `on_block`, `report` `[main.py:HandKnower]`
- `main()` — spins the node `[main.py:main]`
- Given chain constants: `J1 = (0.0692, 0.1166)`, `J2 = (0.0972, 0.2292)`, `J3 = (0.2322, 0.2344)`, `T0 = (0.2932, 0.2344)`, `PAN_X = 0.0388` `[main.py:J1]`
- Data assets (not source): `exercise.md`

## Invariants
- `palm_position` reads `shoulder_lift`, `elbow_flex`, `wrist_flex` and `shoulder_pan` from the joint dict `[main.py:palm_position]`
- Each joint swings everything beyond it about its own pivot: lift moves the elbow, wrist and palm about `J1`; elbow moves the wrist and palm about the moved `J2`; wrist moves the palm about the moved `J3` `[main.py:palm_position]`
- `wrist_roll` does not move the palm, because it spins the gripper about its own axis `[main.py:palm_position]`
- The base pan joint turns the whole plane about the vertical through `x = PAN_X` `[main.py:PAN_X]`
- `report` returns early until at least 6 joints have been received `[main.py:report]`
- The red-block distance is only appended once a block pose has arrived `[main.py:report]`

## Side Effects
- Subscribes to `sensor_msgs/JointState` on `/joint_states` `[main.py:HandKnower]`
- Subscribes to `geometry_msgs/PoseStamped` on `/sim/red_cube/pose` `[main.py:HandKnower]`
- Logs the palm position and block distance once per second via a 1.0 s timer `[main.py:HandKnower]`
- Initialises and shuts down the ROS 2 context `[main.py:main]`

## Verification
- Run: `npm test` (repo-level vitest suite; this directory is a Python exercise starter with no local test runner)
