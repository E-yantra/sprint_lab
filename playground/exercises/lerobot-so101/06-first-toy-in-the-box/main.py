"""Actions: wave the arm with FollowJointTrajectory, then open and close the gripper."""
import rclpy
from rclpy.action import ActionClient
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from builtin_interfaces.msg import Duration
from action_msgs.msg import GoalStatus
from control_msgs.action import FollowJointTrajectory, ParallelGripperCommand
from trajectory_msgs.msg import JointTrajectoryPoint

ARM_JOINTS = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll']


def point(positions, seconds):
    """A trajectory point to reach `seconds` after the goal starts."""
    p = JointTrajectoryPoint()
    p.positions = positions
    p.time_from_start = Duration(sec=int(seconds), nanosec=int(seconds % 1 * 1e9))
    return p


WAVE = [
    point([0.0, -0.3, 0.3, -0.6, -1.57], 1.5),
    point([0.0, -0.3, 0.3, 0.6, -1.57], 2.5),
    point([0.0, -0.3, 0.3, -0.6, -1.57], 3.5),
    point([0.0, -0.3, 0.3, 0.6, -1.57], 4.5),
]


class Waver(Node):
    def __init__(self):
        super().__init__('waver')
        self.arm = ActionClient(self, FollowJointTrajectory, '/arm_controller/follow_joint_trajectory')
        self.gripper = ActionClient(self, ParallelGripperCommand, '/gripper_controller/gripper_cmd')
        self.feedback_count = 0

    def wave(self):
        self.arm.wait_for_server()
        goal = FollowJointTrajectory.Goal()
        goal.trajectory.joint_names = ARM_JOINTS
        goal.trajectory.points = WAVE
        self.get_logger().info('Sending the wave')
        self.arm.send_goal_async(goal, feedback_callback=self.on_feedback).add_done_callback(self.on_goal_response)

    def on_goal_response(self, future):
        handle = future.result()
        if not handle.accepted:
            self.get_logger().error('The wave was rejected')
            return
        self.get_logger().info('Wave accepted')
        handle.get_result_async().add_done_callback(self.on_wave_done)

    def on_feedback(self, msg):
        self.feedback_count += 1
        if self.feedback_count % 10 == 0:  # feedback comes 20 times a second
            error = msg.feedback.error.positions[3]
            self.get_logger().info(f'wrist_flex tracking error: {error:+.3f} rad')

    def on_wave_done(self, future):
        result = future.result()
        name = {GoalStatus.STATUS_SUCCEEDED: 'SUCCEEDED', GoalStatus.STATUS_CANCELED: 'CANCELED',
                GoalStatus.STATUS_ABORTED: 'ABORTED'}.get(result.status, 'other')
        self.get_logger().info(f'Wave finished: status {result.status} ({name}), error_code {result.result.error_code}')
        self.move_gripper(1.0, 'opened', then=lambda: self.move_gripper(0.0, 'closed'))

    def move_gripper(self, position, done_word, then=None):
        """Send the gripper to `position` (rad: 1.0 is open, 0.0 closed), then call `then`."""
        goal = ParallelGripperCommand.Goal()
        goal.command.name = ['gripper']
        goal.command.position = [position]
        self.get_logger().info(f'Moving the gripper to {position} rad')

        def on_result(future):
            result = future.result().result
            self.get_logger().info(f'Gripper {done_word}: reached_goal={result.reached_goal}, stalled={result.stalled}')
            if then:
                then()

        def on_accepted(future):
            future.result().get_result_async().add_done_callback(on_result)

        self.gripper.send_goal_async(goal).add_done_callback(on_accepted)


def main():
    rclpy.init()
    node = Waver()
    node.wave()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
