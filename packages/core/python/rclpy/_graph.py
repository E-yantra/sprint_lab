"""Routing of the page's events to rclpy entities, and the run-wide state rclpy._reset() clears."""
import inspect
import time

from rclpy.task import Task
from simlab import bridge

subscriptions = {}  # bridge handle -> Subscription
services = {}  # bridge handle -> Service
calls = {}  # call id -> (Client, Future)
feedback_routes = {}  # subscription handle -> deliver(data), while a sync action call waits (its feedback skips the executor)
warned = set()
current = None  # (executor, callback_group) while a callback runs
_seq = 0
_call_id = 0  # never reset: a late response from an earlier run can never match a new call


def next_seq():
    global _seq
    _seq += 1
    return _seq


def new_call_id():
    global _call_id
    _call_id += 1
    return _call_id


def _arrived(event):
    """A message goes to its subscription as soon as it arrives, so the queue keeps only the newest
    `depth` even when nothing spins (a rate.sleep() loop), as on ROS 2."""
    deliver = feedback_routes.get(event['sub'])
    subscription = subscriptions.get(event['sub'])
    if deliver is not None:
        deliver(event['data'])
    elif subscription is not None:
        subscription._enqueue(event['data'])
    else:
        bridge._pending.append(event)  # its subscription is still being created: route() delivers it later


bridge.set_sink(('msg',), _arrived)


def route(events):
    """Hand each event to its entity: messages to subscriptions, requests to services, responses to futures."""
    for event in events:
        kind = event['t']
        if kind == 'msg':
            subscription = subscriptions.get(event['sub'])
            if subscription is not None:
                subscription._enqueue(event['data'])
        elif kind == 'req':
            service = services.get(event['srv'])
            if service is not None:
                service._enqueue(event['call'], event['data'])
            else:
                bridge.send({'op': 'respond', 'call': event['call'], 'error': 'The service was destroyed'})
        elif kind == 'res':
            entry = calls.pop(event['call'], None)
            if entry is not None:
                client, future = entry
                client._receive(future, event)


def reset():
    global current, _seq
    subscriptions.clear()
    services.clear()
    calls.clear()
    feedback_routes.clear()
    warned.clear()
    current = None
    _seq = 0


DEADLOCK = ('{what} inside a callback would deadlock on real ROS 2: the executor cannot deliver the response '
            'while this callback waits for it. It works in the browser, but on the real arm use call_async() '
            'and await it, or a MultiThreadedExecutor with a ReentrantCallbackGroup for this client.')


def wait_for_response(call, timeout_sec, feedback=None):
    """Wait for the response to `call` only. True if it arrived.

    While waiting, run the work that can produce the response — queued service requests and
    ready tasks, but never timers or subscriptions — so a service or action server in this
    same program can answer a sync call even from inside a callback, where the executor is
    busy with the caller. `feedback` is (subscription, deliver): messages on that subscription
    go to `deliver(data)` instead of waiting for the executor (an action client's feedback).
    """
    end = None if timeout_sec is None else time.monotonic() + timeout_sec
    future = calls[call][1]
    if feedback:
        feedback_routes[feedback[0].handle] = feedback[1]
    try:
        while True:
            route(bridge.take())
            if future.done():
                return True
            if not _response_work(future):
                if end is None:
                    bridge.idle(0.1)
                    continue
                wait = end - time.monotonic()
                if wait <= 0:
                    return False
                bridge.idle(min(wait, 0.1))
    finally:
        if feedback:
            feedback_routes.pop(feedback[0].handle, None)


def _response_work(future):
    """One piece of work that could complete a sync call: the oldest queued service request,
    or one step of a ready task. Timers and subscriptions wait for the executor — running
    them here could re-enter the caller. False when there is none."""
    executor = future._executor
    best = None
    for service in list(services.values()):
        seq = service._first_seq()
        if seq is not None and (best is None or seq < best[0]):
            best = (seq, service)
    if best is not None:
        _run_response_callback(best[1].callback_group, best[1]._take_and_run, executor)
        return True
    if executor is not None:
        executor._tasks = [task for task in executor._tasks if not task.done()]
        for task in executor._tasks:
            if task.ready():
                _run_response_callback(None, lambda: executor._step(task), executor)
                return True
    return False


def _run_response_callback(group, fn, executor):
    """Run one callback while a sync wait blocks, tracking it as the running callback like the executor does."""
    global current
    previous = current
    current = (executor, group)
    try:
        result = fn()
        if inspect.iscoroutine(result):
            task = Task(lambda: result, executor=executor)
            if executor is not None:
                executor._tasks.append(task)
            task()
            if task.done() and task.exception() is not None:
                raise task.exception()
    finally:
        current = previous


NO_SPIN = ('{what} outside a callback, with nothing spinning the node, waits forever on real ROS 2: no executor '
           'delivers the response. It works in the browser, which has no threads. On the real arm use call_async() '
           'and rclpy.spin_until_future_complete(node, future) (for actions, send_goal_async() and '
           'get_result_async()), or spin the node in another thread.')
RATE = ('rate.sleep() waits forever on real ROS 2 unless an executor spins the node in another thread: its timer '
        'never fires. It works in the browser. On the real arm drive the loop with a timer (create_timer), or spin '
        'the node in another thread.')
BLOCKING_CANCEL = ('The execute callback of action {name} blocks while a cancel arrives: on real ROS 2 the cancel '
                   'request waits until the callback returns, so it is never seen in time. It works in the browser. '
                   'On the real arm give the action server a ReentrantCallbackGroup and spin a MultiThreadedExecutor.')


def single_threaded():
    """True unless the running callback belongs to a MultiThreadedExecutor (nothing runs beside it)."""
    from rclpy.executors import MultiThreadedExecutor

    return current is None or not isinstance(current[0], MultiThreadedExecutor)


def warn_once(node, key, text):
    if key not in warned:
        warned.add(key)
        node.get_logger().warning(text)


def warn_if_deadlock(node, what, group):
    """Warn (once) when a sync call would wait forever on real ROS 2: made outside a callback with nothing
    spinning (the browser has no threads to spin in), or inside a callback that blocks the executor."""
    if current is None:
        warn_once(node, (id(node), what), NO_SPIN.format(what=what))
        return
    from rclpy.callback_groups import MutuallyExclusiveCallbackGroup
    from rclpy.executors import MultiThreadedExecutor

    executor, running_group = current
    single = not isinstance(executor, MultiThreadedExecutor)
    same = running_group is group and isinstance(group, MutuallyExclusiveCallbackGroup)
    key = (id(node), what)
    if (single or same) and key not in warned:
        warned.add(key)
        node.get_logger().warning(DEADLOCK.format(what=what))
