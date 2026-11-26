"""rclpy.action.ActionClient."""
import os
import time

from action_msgs.msg import GoalInfo, GoalStatus
from simlab import bridge, msgs
from unique_identifier_msgs.msg import UUID

from rclpy import _graph
from rclpy.publisher import type_name
from rclpy.qos import DurabilityPolicy, QoSProfile
from rclpy.task import Future


class ClientGoalHandle:
    def __init__(self, action_client, goal_id, goal_response):
        self._client = action_client
        self._goal_id = goal_id
        self._goal_response = goal_response
        self._status = GoalStatus.STATUS_ACCEPTED if goal_response.accepted else GoalStatus.STATUS_UNKNOWN

    def __eq__(self, other):
        return isinstance(other, ClientGoalHandle) and self._goal_id == other._goal_id

    def __hash__(self):
        return hash(tuple(self._goal_id.uuid))

    def __repr__(self):
        return f'ClientGoalHandle <id: {list(self._goal_id.uuid)}, accepted: {self.accepted}, status: {self.status}>'

    @property
    def goal_id(self):
        return self._goal_id

    @property
    def stamp(self):
        return self._goal_response.stamp

    @property
    def accepted(self):
        return self._goal_response.accepted

    @property
    def status(self):
        return self._status

    def cancel_goal(self):
        return self._client._cancel_goal(self)

    def cancel_goal_async(self):
        return self._client._cancel_goal_async(self)

    def get_result(self):
        return self._client._get_result(self)

    def get_result_async(self):
        return self._client._get_result_async(self)


class ActionClient:
    def __init__(self, node, action_type, action_name, *, callback_group=None, goal_service_qos_profile=None,
                 result_service_qos_profile=None, cancel_service_qos_profile=None, feedback_sub_qos_profile=None,
                 status_sub_qos_profile=None):
        self._node = node
        self._action_type = action_type
        self._action_name = action_name
        self.callback_group = callback_group or node.default_callback_group
        impl = action_type.Impl
        base = f'{action_name}/_action'
        group = self.callback_group
        self._goal_client = node.create_client(impl.SendGoalService, f'{base}/send_goal', callback_group=group)
        self._cancel_client = node.create_client(impl.CancelGoalService, f'{base}/cancel_goal', callback_group=group)
        self._result_client = node.create_client(impl.GetResultService, f'{base}/get_result', callback_group=group)
        self._feedback_sub = node.create_subscription(impl.FeedbackMessage, f'{base}/feedback', self._on_feedback, 10,
                                                      callback_group=group)
        self._status_sub = node.create_subscription(impl.GoalStatusMessage, f'{base}/status', self._on_status,
                                                    QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL),
                                                    callback_group=group)
        self._feedback_callbacks = {}  # uuid -> callback
        self._handles = {}  # uuid -> ClientGoalHandle (accepted, not finished)

    def send_goal_async(self, goal, feedback_callback=None, goal_uuid=None):
        goal_id, request = self._goal_request(goal, feedback_callback, goal_uuid)
        inner = self._goal_client.call_async(request)
        outer = Future(executor=self._node.executor)

        def on_response(future):
            try:
                response = future.result()
            except Exception as error:  # noqa: BLE001 - handed to whoever waits on the goal
                self._feedback_callbacks.pop(tuple(goal_id.uuid), None)
                outer.set_exception(error)
                return
            outer.set_result(self._make_handle(goal_id, response))

        # Internal: runs the moment the response arrives (not as a task), so the goal handle is ready at once.
        inner._waiters.append(lambda: on_response(inner))
        return outer

    def send_goal(self, goal, feedback_callback=None, goal_uuid=None):
        """Send a goal and wait for its result (the GetResult response, or None if rejected); this goal's feedback is delivered meanwhile."""
        _graph.warn_if_deadlock(self._node, f'send_goal() on {self._action_name}', self.callback_group)
        goal_id, request = self._goal_request(goal, feedback_callback, goal_uuid)
        handle = self._make_handle(goal_id, self._call_sync(self._goal_client, request))
        if not handle.accepted:
            return None
        return self._result_sync(handle)

    def server_is_ready(self):
        return all(c.service_is_ready() for c in (self._goal_client, self._cancel_client, self._result_client))

    def wait_for_server(self, timeout_sec=None):
        end = None if timeout_sec is None else time.monotonic() + timeout_sec
        while not self.server_is_ready():
            if end is not None and time.monotonic() >= end:
                return False
            bridge.idle(0.05)
        return True

    def destroy(self):
        for client in (self._goal_client, self._cancel_client, self._result_client):
            self._node.destroy_client(client)
        for subscription in (self._feedback_sub, self._status_sub):
            self._node.destroy_subscription(subscription)

    def _goal_request(self, goal, feedback_callback, goal_uuid):
        if not isinstance(goal, self._action_type.Goal):
            raise TypeError(f'Expected {type_name(self._action_type.Goal)}, got {type_name(type(goal))}')
        goal_id = goal_uuid if goal_uuid is not None else UUID(uuid=list(os.urandom(16)))
        if feedback_callback is not None:
            self._feedback_callbacks[tuple(goal_id.uuid)] = feedback_callback
        return goal_id, self._action_type.Impl.SendGoalService.Request(goal_id=goal_id, goal=goal)

    def _make_handle(self, goal_id, response):
        handle = ClientGoalHandle(self, goal_id, response)
        key = tuple(goal_id.uuid)
        if response.accepted:
            self._handles[key] = handle
        else:
            self._feedback_callbacks.pop(key, None)
        return handle

    def _ended(self, handle, status):
        handle._status = status
        key = tuple(handle.goal_id.uuid)
        executor = self._node.executor
        if executor is None:
            self._forget(key)
        else:
            # Feedback queued before the result is still delivered first: the executor
            # runs queued messages before tasks, as rclpy handles subscriptions before responses.
            executor.create_task(self._forget, key)

    def _forget(self, key):
        self._feedback_callbacks.pop(key, None)
        self._handles.pop(key, None)

    def _on_feedback(self, message):
        callback = self._feedback_callbacks.get(tuple(message.goal_id.uuid))
        if callback is not None:
            return callback(message)
        return None

    def _on_status(self, message):
        for status in message.status_list:
            handle = self._handles.get(tuple(status.goal_info.goal_id.uuid))
            if handle is not None:
                handle._status = status.status

    def _get_result_async(self, handle):
        future = self._result_client.call_async(self._action_type.Impl.GetResultService.Request(goal_id=handle.goal_id))
        # Internal: update the handle the moment the result arrives, before anyone's done callbacks.
        future._waiters.append(lambda: self._ended(handle, future.result().status) if future.exception() is None and not future.cancelled() else None)
        return future

    def _get_result(self, handle):
        _graph.warn_if_deadlock(self._node, f'get_result() on {self._action_name}', self.callback_group)
        return self._result_sync(handle)

    def _result_sync(self, handle):
        response = self._call_sync(self._result_client,
                                   self._action_type.Impl.GetResultService.Request(goal_id=handle.goal_id))
        self._ended(handle, response.status)
        return response

    def _cancel_goal_async(self, handle):
        request = self._action_type.Impl.CancelGoalService.Request(goal_info=GoalInfo(goal_id=handle.goal_id))
        return self._cancel_client.call_async(request)

    def _cancel_goal(self, handle):
        _graph.warn_if_deadlock(self._node, f'cancel_goal() on {self._action_name}', self.callback_group)
        request = self._action_type.Impl.CancelGoalService.Request(goal_info=GoalInfo(goal_id=handle.goal_id))
        return self._call_sync(self._cancel_client, request)

    def _call_sync(self, client, request):
        """Wait for this request's response; meanwhile deliver this client's feedback, but nothing else."""
        future = client.call_async(request)
        feedback = self._feedback_sub
        _graph.wait_for_response(future._call_id, None, feedback=(
            feedback, lambda data: self._on_feedback(msgs.from_dict(feedback.msg_type, data))))
        return future.result()
