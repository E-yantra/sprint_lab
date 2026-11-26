"""Where is my hand? Forward kinematics: joint angles -> gripper position.

Press Run. Once a second the node computes where the gripper's palm is from
the joint angles, and how far that is from the red block. Drive the arm with
the sliders and watch the numbers follow.
"""
import math

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from geometry_msgs.msg import PoseStamped
from sensor_msgs.msg import JointState

# The arm's planar chain, measured from its CAD, in metres, zero pose.
# J1, J2, J3 are the shoulder, elbow and wrist pivots; T0 is the gripper's
# palm. x points in front of the arm, z is up. The base (pan) joint turns
# this whole plane about the vertical through x = PAN_X.
J1 = (0.0692, 0.1166)
J2 = (0.0972, 0.2292)
J3 = (0.2322, 0.2344)
T0 = (0.2932, 0.2344)
PAN_X = 0.0388


def rotate(p, about, angle):
    """Rotate point p about the point `about` by `angle` radians."""
    x, z = p[0] - about[0], p[1] - about[1]
    c, s = math.cos(angle), math.sin(angle)
    return (about[0] + c * x - s * z, about[1] + s * x + c * z)


def palm_position(joints):
    """Gripper palm position (x, y, z) in metres, from angles in radians.

    Each joint swings everything beyond it about its own pivot: the lift
    moves the elbow, wrist and palm about J1, the elbow moves the wrist and
    palm about the moved J2, and so on. The wrist roll spins the gripper
    about its own axis, so it does not move the palm at all.
    """
    lift = joints['shoulder_lift']
    elbow = joints['elbow_flex']
    wrist = joints['wrist_flex']
    j2 = rotate(J2, J1, -lift)
    j3 = rotate(rotate(J3, J1, -lift), j2, -elbow)
    palm = rotate(rotate(rotate(T0, J1, -lift), j2, -elbow), j3, -wrist)
    pan = joints['shoulder_pan']
    x = PAN_X + (palm[0] - PAN_X) * math.cos(pan)
    y = -(palm[0] - PAN_X) * math.sin(pan)
    return (x, y, palm[1])


class HandKnower(Node):
    def __init__(self):
        super().__init__('hand_knower')
        self.joints = {}
        self.block = None
        self.create_subscription(JointState, '/joint_states', self.on_joints, 10)
        self.create_subscription(PoseStamped, '/sim/red_cube/pose', self.on_block, 10)
        self.create_timer(1.0, self.report)

    def on_joints(self, msg):
        self.joints = dict(zip(msg.name, msg.position))

    def on_block(self, msg):
        self.block = msg.pose.position

    def report(self):
        if len(self.joints) < 6:
            return
        palm = palm_position(self.joints)
        text = f'palm at x={palm[0]:.3f} y={palm[1]:.3f} z={palm[2]:.3f}'
        if self.block is not None:
            d = math.dist(palm, (self.block.x, self.block.y, self.block.z))
            text += f', red block {d:.3f} m away'
        self.get_logger().info(text)


def main():
    rclpy.init()
    node = HandKnower()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
