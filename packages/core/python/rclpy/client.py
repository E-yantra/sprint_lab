"""rclpy.client.Client."""
import time

from simlab import bridge, msgs

from rclpy import _graph
from rclpy.publisher import type_name
from rclpy.task import Future


class Client:
    def __init__(self, node, srv_type, srv_name, callback_group, qos_profile):
        info = bridge.call('client', node=node.handle, name=srv_name, type=srv_type._type)
        self._handle = info['id']
        self._name = info['name']
        self.srv_type = srv_type
        self.callback_group = callback_group
        self.qos_profile = qos_profile
        self._node = node
        self._pending = {}  # call id -> Future
        callback_group.add_entity(self)

    @property
    def handle(self):
        return self._handle

    @property
    def srv_name(self):
        return self._name

    def call_async(self, request):
        if not isinstance(request, self.srv_type.Request):
            raise TypeError(f'Expected {type_name(self.srv_type.Request)}, got {type_name(type(request))}')
        call = _graph.new_call_id()
        future = Future(executor=self._node.executor)
        future._call_id = call
        self._pending[call] = future
        _graph.calls[call] = (self, future)
        bridge.send({'op': 'request', 'cli': self._handle, 'call': call, 'data': msgs.to_dict(request)})
        return future

    def call(self, request, timeout_sec=None):
        """Send a request and wait for its response only (no other callbacks run meanwhile)."""
        _graph.warn_if_deadlock(self._node, f'client.call() on {self._name}', self.callback_group)
        future = self.call_async(request)
        if not _graph.wait_for_response(future._call_id, timeout_sec):
            self.remove_pending_request(future)
            raise TimeoutError('Timeout waiting for response')
        return future.result()

    def remove_pending_request(self, future):
        call = getattr(future, '_call_id', None)
        self._pending.pop(call, None)
        _graph.calls.pop(call, None)

    def service_is_ready(self):
        return bool(bridge.call('service_ready', id=self._handle))

    def wait_for_service(self, timeout_sec=None):
        end = None if timeout_sec is None else time.monotonic() + timeout_sec
        while not self.service_is_ready():
            if end is not None and time.monotonic() >= end:
                return False
            bridge.idle(0.05)
        return True

    def _receive(self, future, event):
        self._pending.pop(event['call'], None)
        if future.cancelled():
            return
        if event['ok']:
            future.set_result(msgs.from_dict(self.srv_type.Response, event['data']))
        else:
            future.set_exception(RuntimeError(event['error']))

    def destroy(self):
        return self._node.destroy_client(self)

    def _destroy(self, remote=True):
        for call in self._pending:
            _graph.calls.pop(call, None)
        self._pending.clear()
        if remote:
            bridge.call('destroy', id=self._handle)
