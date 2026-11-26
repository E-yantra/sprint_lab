"""Services: call one (/sim/reset), then offer your own (add_two_ints)."""
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from example_interfaces.srv import AddTwoInts
from std_srvs.srv import Trigger


class ServiceNode(Node):
    def __init__(self):
        super().__init__('service_node')
        self.reset_client = self.create_client(Trigger, '/sim/reset')
        self.create_service(AddTwoInts, 'add_two_ints', self.add_two_ints)

    def reset_sim(self):
        if not self.reset_client.wait_for_service(timeout_sec=2.0):
            self.get_logger().error('/sim/reset is not available')
            return
        future = self.reset_client.call_async(Trigger.Request())
        rclpy.spin_until_future_complete(self, future)
        reply = future.result()
        self.get_logger().info(f'/sim/reset answered: success={reply.success}, message="{reply.message}"')

    def add_two_ints(self, request, response):
        response.sum = request.a + request.b
        self.get_logger().info(f'{request.a} + {request.b} = {response.sum}')
        return response


def main():
    rclpy.init()
    node = ServiceNode()
    node.reset_sim()
    node.get_logger().info('Serving /add_two_ints. Call it from the terminal.')
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
