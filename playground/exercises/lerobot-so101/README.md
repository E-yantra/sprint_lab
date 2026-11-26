# LeRobot SO-101 Exercises

## Overview
Groups the SO-101 arm exercise starters. The sequence walks from a first ROS 2
node through forward kinematics, inverse kinematics, actions, services and
parameters, all against the same five-joint arm
(`shoulder_pan`, `shoulder_lift`, `elbow_flex`, `wrist_flex`, `wrist_roll`).

Directories 01, 02 and 09 hold only an `exercise.md` task page and no starter
source, so they have no contract file here.

## Subdirectories & Boundaries
- 03-where-is-my-hand: [./03-where-is-my-hand/README.md](./03-where-is-my-hand/README.md) - Forward kinematics: joint angles to gripper palm position, plus distance to the red block
- 04-reach-for-the-red-block: [./04-reach-for-the-red-block/README.md](./04-reach-for-the-red-block/README.md) - Inverse kinematics by coordinate descent, published as a joint trajectory
- 05-the-chatterbox: [./05-the-chatterbox/README.md](./05-the-chatterbox/README.md) - First node: log the shoulder angle and cycle through two poses
- 06-first-toy-in-the-box: [./06-first-toy-in-the-box/README.md](./06-first-toy-in-the-box/README.md) - Action clients: wave with `FollowJointTrajectory`, then open and close the gripper
- 07-ask-the-bot: [./07-ask-the-bot/README.md](./07-ask-the-bot/README.md) - Services: call `/sim/reset`, then serve `add_two_ints`
- 08-bedtime-cleanup: [./08-bedtime-cleanup/README.md](./08-bedtime-cleanup/README.md) - Parameters and timers: a wave whose speed and amplitude change at runtime
- 01-meet-your-tidy-bot: task page only (`exercise.md`), no starter source
- 02-helping-hand: task page only (`exercise.md`), no starter source
- 09-room-inspection: task page only (`exercise.md`), no starter source
