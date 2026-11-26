"""rclpy.action.ActionServer, built from services and topics as rcl does:
<name>/_action/send_goal, cancel_goal, get_result, feedback and status."""
import inspect
import sys
from enum import Enum

from action_msgs.msg import GoalInfo, GoalStatus, GoalStatusArray
from action_msgs.srv import CancelGoal
from simlab import bridge

from rclpy.publisher import type_name
from rclpy.qos import DurabilityPolicy, QoSProfile
from rclpy.task import Future, Task


class GoalResponse(Enum):
    REJECT = 1
    ACCEPT = 2


class CancelResponse(Enum):
    REJECT = 1
    ACCEPT = 2


def default_goal_callback(goal_request):
    return GoalResponse.ACCEPT


def default_handle_accepted_callback(goal_handle):
    goal_handle.execute()


def default_cancel_callback(cancel_request):
    return CancelResponse.REJECT


_ACTIVE = (GoalStatus.STATUS_ACCEPTED, GoalStatus.STATUS_EXECUTING, GoalStatus.STATUS_CANCELING)
_CANCELABLE = (GoalStatus.STATUS_ACCEPTED, GoalStatus.STATUS_EXECUTING)
_STATE = {0: 'UNKNOWN', 1: 'ACCEPTED', 2: 'EXECUTING', 3: 'CANCELING', 4: 'SUCCEEDED', 5: 'CANCELED', 6: 'ABORTED'}
KEEP_ENDED = 100


def _key(goal_id):
    return tuple(goal_id.uuid)


def _hex(goal_id):
    return ''.join(f'{b:02x}' for b in goal_id.uuid)


def _not_after(a, b):
    return (a.sec, a.nanosec) <= (b.sec, b.nanosec)


class ServerGoalHandle:
    def __init__(self, server, goal_info, goal_request):
        self._server = server
        self._goal_info = goal_info
        self._request = goal_request
        self._status = GoalStatus.STATUS_ACCEPTED

    @property
    def request(self):
        return self._request

    @property
    def goal_id(self):
        return self._goal_info.goal_id

    @property
    def status(self):
        return self._status

    @property
    def is_active(self):
        return self._status in _ACTIVE

    @property
    def is_cancel_requested(self):
        self._server._serve_cancels()  # a blocking execute callback still hears about cancels
        return self._status == GoalStatus.STATUS_CANCELING

    def execute(self, execute_callback=None):
        self._server._execute(self, execute_callback)

    def publish_feedback(self, feedback):
        feedback_type = self._server._action_type.Feedback
        if not isinstance(feedback, feedback_type):
            raise TypeError(f'Expected {type_name(feedback_type)}, got {type_name(type(feedback))}')
        if self.is_active:
            message = self._server._action_type.Impl.FeedbackMessage(goal_id=self.goal_id, feedback=feedback)
            self._server._feedback_pub.publish(message)

    def succeed(self):
        self._end(GoalStatus.STATUS_SUCCEEDED, 'SUCCEED')

    def abort(self):
        self._end(GoalStatus.STATUS_ABORTED, 'ABORT')

    def canceled(self):
        self._end(GoalStatus.STATUS_CANCELED, 'CANCELED')

    def _end(self, status, event):
        allowed = (GoalStatus.STATUS_CANCELING,) if status == GoalStatus.STATUS_CANCELED else (
            GoalStatus.STATUS_EXECUTING, GoalStatus.STATUS_CANCELING)
        if self._status not in allowed:
            raise RuntimeError(f'Failed to update goal state: goal_handle attempted invalid transition from state '
                               f'{_STATE[self._status]} with event {event}')
        self._status = status
        self._server._publish_status()


class ActionServer:
    def __init__(self, node, action_type, action_name, execute_callback, *, callback_group=None,
                 goal_callback=default_goal_callback, handle_accepted_callback=default_handle_accepted_callback,
                 cancel_callback=default_cancel_callback, goal_service_qos_profile=None,
                 result_service_qos_profile=None, cancel_service_qos_profile=None, feedback_pub_qos_profile=None,
                 status_pub_qos_profile=None, result_timeout=900):
        self._node = node
        self._action_type = action_type
        self._name = action_name
        self._execute_callback = execute_callback
        self._goal_callback = goal_callback
        self._handle_accepted_callback = handle_accepted_callback
        self._cancel_callback = cancel_callback
        self.callback_group = callback_group or node.default_callback_group
        self._goals = {}  # uuid -> ServerGoalHandle
        self._results = {}  # uuid -> GetResult response, for ended goals
        self._result_waiters = {}  # uuid -> [Future]
        impl = action_type.Impl
        base = f'{action_name}/_action'
        group = self.callback_group
        self._send_goal = node.create_service(impl.SendGoalService, f'{base}/send_goal', self._on_send_goal, callback_group=group)
        self._cancel = node.create_service(impl.CancelGoalService, f'{base}/cancel_goal', self._on_cancel, callback_group=group)
        self._get_result = node.create_service(impl.GetResultService, f'{base}/get_result', self._on_get_result, callback_group=group)
        self._feedback_pub = node.create_publisher(impl.FeedbackMessage, f'{base}/feedback', 10)
        self._status_pub = node.create_publisher(impl.GoalStatusMessage, f'{base}/status',
                                                 QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL))

    def destroy(self):
        for handle in self._goals.values():
            if handle.is_active:
                handle._status = GoalStatus.STATUS_ABORTED
        for service in (self._send_goal, self._cancel, self._get_result):
            self._node.destroy_service(service)
        for publisher in (self._feedback_pub, self._status_pub):
            self._node.destroy_publisher(publisher)

    def _on_send_goal(self, request, response):
        decision = self._goal_callback(request.goal)
        if inspect.isawaitable(decision):  # an async goal_callback: rclpy awaits it
            return self._send_goal_later(decision, request, response)
        return self._answer_goal(decision, request, response)

    async def _send_goal_later(self, decision, request, response):
        return self._answer_goal(await decision, request, response)

    def _answer_goal(self, decision, request, response):
        accepted = decision == GoalResponse.ACCEPT
        response.accepted = accepted
        response.stamp = self._node.get_clock().now().to_msg()
        if accepted:
            handle = ServerGoalHandle(self, GoalInfo(goal_id=request.goal_id, stamp=response.stamp), request.goal)
            self._goals[_key(request.goal_id)] = handle
            self._publish_status()
            self._run_later(self._handle_accepted_callback, handle)  # after the client has its answer
        return response

    def _execute(self, handle, execute_callback):
        if handle._status == GoalStatus.STATUS_ACCEPTED:
            handle._status = GoalStatus.STATUS_EXECUTING
            self._publish_status()
        self._run_later(self._run_execute, execute_callback or self._execute_callback, handle)

    async def _run_execute(self, callback, handle):
        try:
            result = callback(handle)
            if inspect.isawaitable(result):
                result = await result
        except Exception as error:  # noqa: BLE001 - as rclpy: log it, abort the goal, keep serving
            from simlab import runner

            result = self._action_type.Result()
            self._node.get_logger().error(f'Error raised in execute callback: {error}')
            print(runner.describe(error)['traceback'], file=sys.stderr)
        if handle.is_active:
            self._node.get_logger().warning(f'Goal state not set, assuming aborted. Goal ID: {_hex(handle.goal_id)}')
            handle._status = GoalStatus.STATUS_ABORTED
            self._publish_status()
        if not isinstance(result, self._action_type.Result):
            # Real rclpy fails here too (its result field refuses anything else), ending the program.
            hint = ' (did you forget "return result"?)' if result is None else ''
            raise TypeError(f'The execute callback of action {self._name} must return a '
                            f'{type_name(self._action_type.Result)}, got {type(result).__name__}{hint}')
        self._finish(handle, result)

    def _finish(self, handle, result):
        key = _key(handle.goal_id)
        response = self._action_type.Impl.GetResultService.Response(status=handle.status, result=result)
        self._results[key] = response
        for future in self._result_waiters.pop(key, []):
            future.set_result(response)
        while len(self._results) > KEEP_ENDED:
            oldest = next(iter(self._results))
            del self._results[oldest]
            self._goals.pop(oldest, None)

    def _on_cancel(self, request, response):
        info = request.goal_info
        zero_id = all(b == 0 for b in info.goal_id.uuid)
        zero_stamp = info.stamp.sec == 0 and info.stamp.nanosec == 0
        goals = list(self._goals.values())
        if zero_id:
            candidates = [g for g in goals if zero_stamp or _not_after(g._goal_info.stamp, info.stamp)]
        else:
            target = self._goals.get(_key(info.goal_id))
            if target is None:
                response.return_code = CancelGoal.Response.ERROR_UNKNOWN_GOAL_ID
                return response
            older = [] if zero_stamp else [g for g in goals if g is not target and _not_after(g._goal_info.stamp, info.stamp)]
            candidates = [target] + older
        cancelable = [g for g in candidates if g._status in _CANCELABLE]
        if not zero_id and not cancelable:
            response.return_code = CancelGoal.Response.ERROR_GOAL_TERMINATED
            return response
        decisions = [(g, self._cancel_callback(g)) for g in cancelable]
        if any(inspect.isawaitable(d) for _, d in decisions):  # an async cancel_callback: rclpy awaits it
            return self._cancel_later(decisions, cancelable, response)
        return self._answer_cancel(decisions, cancelable, response)

    async def _cancel_later(self, decisions, cancelable, response):
        resolved = [(g, (await d) if inspect.isawaitable(d) else d) for g, d in decisions]
        return self._answer_cancel(resolved, cancelable, response)

    def _answer_cancel(self, decisions, cancelable, response):
        canceling = [g for g, d in decisions if d == CancelResponse.ACCEPT]
        for g in canceling:
            g._status = GoalStatus.STATUS_CANCELING
        if canceling:
            self._publish_status()
        response.return_code = (CancelGoal.Response.ERROR_NONE if canceling or not cancelable
                                else CancelGoal.Response.ERROR_REJECTED)
        response.goals_canceling = [g._goal_info for g in canceling]
        return response

    async def _on_get_result(self, request, response):
        key = _key(request.goal_id)
        if key in self._results:
            return self._results[key]
        if key not in self._goals:
            response.status = GoalStatus.STATUS_UNKNOWN
            return response
        future = Future()
        self._result_waiters.setdefault(key, []).append(future)
        return await future

    def _serve_cancels(self):
        """Answer cancel requests now (the browser has one thread, and the execute callback may be blocking)."""
        from rclpy import _graph
        from rclpy.callback_groups import MutuallyExclusiveCallbackGroup

        service = self._cancel
        while True:
            event = bridge.take_matching(lambda e: e['t'] == 'req' and e['srv'] == service.handle)
            if event is None:
                break
            service._enqueue(event['call'], event['data'])
        if service._requests and (_graph.single_threaded() or isinstance(self.callback_group, MutuallyExclusiveCallbackGroup)):
            # The executor did not get to this cancel: the execute callback is blocking it, as it would on ROS 2.
            _graph.warn_once(self._node, (id(self), 'blocking cancel'), _graph.BLOCKING_CANCEL.format(name=self._name))
        while service._requests:
            pending = service._take_and_run()
            if pending is not None:
                self._step_now(pending)

    def _step_now(self, coroutine):
        """Run an answer's coroutine (an async cancel_callback) as far as it goes now; if it waits, the executor finishes it."""
        executor = self._node.executor
        task = Task(lambda: coroutine, executor=executor)
        task()
        if task.done():
            task.result()  # raises what the callback raised
        elif executor is not None:
            executor._tasks.append(task)

    def _publish_status(self):
        self._status_pub.publish(GoalStatusArray(status_list=[
            GoalStatus(goal_info=g._goal_info, status=g._status) for g in self._goals.values()]))

    def _run_later(self, fn, *args):
        executor = self._node.executor
        if executor is not None:
            executor.create_task(fn, *args)
        else:
            result = fn(*args)
            if inspect.iscoroutine(result):
                result.close()
                raise RuntimeError('An action server needs its node to be spinning (rclpy.spin(node))')
