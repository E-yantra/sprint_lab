"""rclpy for the browser: the ROS 2 Lyrical (rclpy 10.0) API, talking to the
simulator's ROS graph in the page. The differences from real rclpy:
callbacks run one at a time (there are no threads), node clocks follow sim
time (use_sim_time is true by default), and QoS settings do not change
delivery."""
from simlab import msgs as _msgs

_msgs.install()

from rclpy import _graph  # noqa: E402
from rclpy import context as _context  # noqa: E402
from rclpy import logging as _logging  # noqa: E402

_global_executor = None


class _InitContextManager:
    def __init__(self, context):
        self._context = context

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self._context.try_shutdown()


def get_default_context(*, shutting_down=False):
    return _context.get_default_context()


def init(args=None, *, context=None, domain_id=None, signal_handler_options=None):
    context = context or _context.get_default_context()
    context.init(args, domain_id=domain_id)
    return _InitContextManager(context)


def shutdown(*, context=None, uninstall_handlers=None):
    global _global_executor
    (context or _context.get_default_context()).shutdown()
    if context is None and _global_executor is not None:
        _global_executor.shutdown()
        _global_executor = None


def try_shutdown(*, context=None, uninstall_handlers=None):
    global _global_executor
    (context or _context.get_default_context()).try_shutdown()
    if context is None and _global_executor is not None:
        _global_executor.shutdown()
        _global_executor = None


def ok(*, context=None):
    return (context or _context.get_default_context()).ok()


def create_node(node_name, **kwargs):
    from rclpy.node import Node

    return Node(node_name, **kwargs)


def get_global_executor():
    global _global_executor
    if _global_executor is None:
        from rclpy.executors import SingleThreadedExecutor

        _global_executor = SingleThreadedExecutor()
    return _global_executor


def spin(node, executor=None):
    executor = get_global_executor() if executor is None else executor
    try:
        executor.add_node(node)
        while executor.context.ok():
            executor.spin_once()
    finally:
        executor.remove_node(node)


def spin_once(node, *, executor=None, timeout_sec=None):
    executor = get_global_executor() if executor is None else executor
    try:
        executor.add_node(node)
        executor.spin_once(timeout_sec=timeout_sec)
    finally:
        executor.remove_node(node)


def spin_until_future_complete(node, future, executor=None, timeout_sec=None):
    executor = get_global_executor() if executor is None else executor
    try:
        executor.add_node(node)
        executor.spin_until_future_complete(future, timeout_sec)
    finally:
        executor.remove_node(node)


def _reset():
    """Forget everything from the previous run (simlab.runner calls this)."""
    global _global_executor
    _global_executor = None
    _context._reset()
    _graph.reset()
    _logging._reset()
