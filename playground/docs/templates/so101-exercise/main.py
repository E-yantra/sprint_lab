"""Template starter: standard rclpy, written the way it runs on the real SO-101."""
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from sensor_msgs.msg import JointState


class TemplateNode(Node):
    def __init__(self):
        super().__init__('template_node')
        self.latest = None
        self.create_subscription(JointState, '/joint_states', self.on_joint_states, 10)
        # Timers, not loops with sleep(): they run on simulation time here and on the robot.
        self.create_timer(1.0, self.report)

    def on_joint_states(self, msg):
        self.latest = msg

    def report(self):
        if self.latest is None:
            return
        elbow = self.latest.position[self.latest.name.index('elbow_flex')]
        self.get_logger().info(f'elbow_flex = {elbow:.3f} rad')
        # TODO: the participant's part goes here.


def main():
    rclpy.init()
    node = TemplateNode()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
