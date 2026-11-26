"""Parameters and timers: a wave whose speed you change while the node runs."""
import math

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from builtin_interfaces.msg import Duration
from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor, SetParametersResult
from trajectory_msgs.msg import JointTrajectory, JointTrajectoryPoint

ARM_JOINTS = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll']
REST = [0.0, -0.4, 0.6, 0.0, -1.57]
PERIOD = 0.1  # seconds between ticks


class ParamWaver(Node):
    def __init__(self):
        super().__init__('param_waver')
        self.declare_parameter('wave_hz', 0.5)
        # ROS 2 itself keeps amplitude in its range: no callback needed.
        self.declare_parameter('amplitude', 0.6, ParameterDescriptor(
            description='How far the wrist swings, in radians',
            floating_point_range=[FloatingPointRange(from_value=0.0, to_value=1.2)]))
        self.add_on_set_parameters_callback(self.check_parameters)
        self.publisher = self.create_publisher(JointTrajectory, '/arm_controller/joint_trajectory', 10)
        self.phase = 0.0
        self.create_timer(PERIOD, self.tick)

    def check_parameters(self, params):
        for p in params:
            if p.name == 'wave_hz' and not 0.05 <= p.value <= 2.0:
                return SetParametersResult(successful=False, reason='wave_hz must be between 0.05 and 2.0')
        return SetParametersResult(successful=True)

    def tick(self):
        hz = self.get_parameter('wave_hz').value
        amplitude = self.get_parameter('amplitude').value
        self.phase += 2 * math.pi * hz * PERIOD
        positions = list(REST)
        positions[3] = amplitude * math.sin(self.phase)
        point = JointTrajectoryPoint(positions=positions, time_from_start=Duration(nanosec=200_000_000))
        self.publisher.publish(JointTrajectory(joint_names=ARM_JOINTS, points=[point]))


def main():
    rclpy.init()
    node = ParamWaver()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
