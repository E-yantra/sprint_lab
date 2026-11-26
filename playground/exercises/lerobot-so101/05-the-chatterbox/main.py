"""The chatterbox: your first ROS 2 node.

Press Run. The node logs the shoulder angle twice a second and sends the
arm to the next pose every 3 seconds. Press Stop to end it.
"""
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from builtin_interfaces.msg import Duration
from sensor_msgs.msg import JointState
from trajectory_msgs.msg import JointTrajectory, JointTrajectoryPoint

ARM_JOINTS = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll']
POSES = [
    [0.0, -0.5, 0.8, 0.3, -1.57],
    [0.6, -0.2, 0.4, 0.6, -1.57],
]


class Chatterbox(Node):
    def __init__(self):
        super().__init__('chatterbox')
        self.joints = {}
        self.pose = 0
        self.create_subscription(JointState, '/joint_states', self.on_joint_states, 10)
        self.publisher = self.create_publisher(JointTrajectory, '/arm_controller/joint_trajectory', 10)
        self.create_timer(0.5, self.log_shoulder)
        self.create_timer(3.0, self.next_pose)

    def on_joint_states(self, msg):
        self.joints = dict(zip(msg.name, msg.position))

    def log_shoulder(self):
        if 'shoulder_lift' in self.joints:
            self.get_logger().info(f"shoulder_lift = {self.joints['shoulder_lift']:.3f} rad")

    def next_pose(self):
        point = JointTrajectoryPoint()
        point.positions = POSES[self.pose % len(POSES)]
        point.time_from_start = Duration(sec=2)
        trajectory = JointTrajectory()
        trajectory.joint_names = ARM_JOINTS
        trajectory.points = [point]
        self.publisher.publish(trajectory)
        self.get_logger().info(f'Sent pose {self.pose % len(POSES)}')
        self.pose += 1


def main():
    rclpy.init()
    node = Chatterbox()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
