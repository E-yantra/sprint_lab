"""Reach for the red block: inverse kinematics by trial and improvement.

Forward kinematics answers "where is the palm for these angles?" — this
node runs it backwards: it nudges each joint a little, keeps whatever
brings the palm closer to a hover above the red block, and sends the
winning angles to the arm. Press Run and watch it reach.
"""
import math

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from builtin_interfaces.msg import Duration
from geometry_msgs.msg import PoseStamped
from sensor_msgs.msg import JointState
from trajectory_msgs.msg import JointTrajectory, JointTrajectoryPoint

ARM_JOINTS = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll']
LIMITS = {  # joint limits, radians, from the arm's datasheet
    'shoulder_pan': 1.92, 'shoulder_lift': 1.75, 'elbow_flex': 1.69, 'wrist_flex': 1.66,
}

# The planar chain from session 3 (metres, zero pose).
J1 = (0.0692, 0.1166)
J2 = (0.0972, 0.2292)
J3 = (0.2322, 0.2344)
T0 = (0.2932, 0.2344)
PAN_X = 0.0388
HOVER = 0.12  # how high the palm aims above the block's centre


def rotate(p, about, angle):
    x, z = p[0] - about[0], p[1] - about[1]
    c, s = math.cos(angle), math.sin(angle)
    return (about[0] + c * x - s * z, about[1] + s * x + c * z)


def palm_position(angles):
    """Palm position for a dict of angles in radians (session 3's math)."""
    lift, elbow, wrist = angles['shoulder_lift'], angles['elbow_flex'], angles['wrist_flex']
    j2 = rotate(J2, J1, -lift)
    j3 = rotate(rotate(J3, J1, -lift), j2, -elbow)
    palm = rotate(rotate(rotate(T0, J1, -lift), j2, -elbow), j3, -wrist)
    pan = angles['shoulder_pan']
    return (PAN_X + (palm[0] - PAN_X) * math.cos(pan),
            -(palm[0] - PAN_X) * math.sin(pan), palm[1])


def error(angles, target):
    """How far the palm is from the hover point, in metres."""
    p = palm_position(angles)
    return math.dist(p, target)


def solve_ik(start, target, rounds=600):
    """Nudge each joint up and down, keep whatever helps, until it stops helping."""
    angles = dict(start)
    best = error(angles, target)
    steps = {name: 0.05 for name in LIMITS}
    for _ in range(rounds):
        improved = False
        for name, limit in LIMITS.items():
            for direction in (1, -1):
                trial = dict(angles)
                trial[name] = max(-limit, min(limit, trial[name] + direction * steps[name]))
                e = error(trial, target)
                if e < best:
                    angles, best, improved = trial, e, True
                    break
            else:
                steps[name] /= 2  # this joint is at its best: search finer
        if not improved and max(steps.values()) < 1e-4:
            break
    return angles, best


class Reacher(Node):
    def __init__(self):
        super().__init__('reacher')
        self.joints = None
        self.done = False
        self.create_subscription(JointState, '/joint_states', self.on_joints, 10)
        self.create_subscription(PoseStamped, '/sim/red_cube/pose', self.on_block, 10)
        self.publisher = self.create_publisher(JointTrajectory, '/arm_controller/joint_trajectory', 10)

    def on_joints(self, msg):
        self.joints = dict(zip(msg.name, msg.position))
        self.maybe_plan()

    def on_block(self, msg):
        self.block = msg.pose.position
        self.maybe_plan()

    def maybe_plan(self):
        if self.done or self.joints is None or len(self.joints) < 6 or not hasattr(self, 'block'):
            return
        self.done = True
        target = (self.block.x, self.block.y, self.block.z + HOVER)
        angles, e = solve_ik(self.joints, target)
        self.get_logger().info(
            'hovering above the red block: palm ' + ', '.join(f'{v:.3f}' for v in target)
            + f' (missed by {e * 100:.1f} cm)')
        for name in LIMITS:
            self.get_logger().info(f'  {name} = {math.degrees(angles[name]):.1f} deg')
        point = JointTrajectoryPoint(
            positions=[angles[name] for name in ARM_JOINTS], time_from_start=Duration(sec=3))
        trajectory = JointTrajectory(joint_names=ARM_JOINTS, points=[point])
        self.publisher.publish(trajectory)


def main():
    rclpy.init()
    node = Reacher()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
