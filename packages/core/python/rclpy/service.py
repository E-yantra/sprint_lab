"""rclpy.service.Service: requests queue until the executor runs the callback; its response goes back to the caller."""
import inspect
from collections import deque

from simlab import bridge, msgs

from rclpy import _graph


class Service:
    def __init__(self, node, srv_type, srv_name, callback, callback_group, qos_profile):
        info = bridge.call('service', node=node.handle, name=srv_name, type=srv_type._type)
        self._handle = info['id']
        self._name = info['name']
        self.srv_type = srv_type
        self.callback = callback
        self.callback_group = callback_group
        self.qos_profile = qos_profile
        self._node = node
        self._requests = deque()
        callback_group.add_entity(self)
        _graph.services[self._handle] = self

    @property
    def handle(self):
        return self._handle

    @property
    def service_name(self):
        return self._name

    def _enqueue(self, call, data):
        self._requests.append((_graph.next_seq(), call, data))

    def _first_seq(self):
        return self._requests[0][0] if self._requests else None

    def _take_and_run(self):
        _, call, data = self._requests.popleft()
        request = msgs.from_dict(self.srv_type.Request, data)
        try:
            response = self.callback(request, self.srv_type.Response())
        except BaseException as error:
            self._fail(call, f'{type(error).__name__}: {error}')
            raise
        if inspect.iscoroutine(response):
            return self._finish_later(call, response)  # the executor runs it as a task
        self._respond(call, response)
        return None

    async def _finish_later(self, call, coroutine):
        try:
            response = await coroutine
        except BaseException as error:
            self._fail(call, f'{type(error).__name__}: {error}')
            raise
        self._respond(call, response)

    def _respond(self, call, response):
        if not isinstance(response, self.srv_type.Response):
            self._fail(call, 'the callback returned no response')
            raise TypeError(f'The callback of service {self._name} must return a {self.srv_type.Response.__name__}, '
                            f'got {type(response).__name__} (did you forget "return response"?)')
        bridge.send({'op': 'respond', 'call': call, 'data': msgs.to_dict(response)})

    def _fail(self, call, reason):
        bridge.send({'op': 'respond', 'call': call, 'error': f'Service {self._name} failed: {reason}'})

    def destroy(self):
        return self._node.destroy_service(self)

    def _destroy(self, remote=True):
        if _graph.services.pop(self._handle, None) is None:
            return
        while self._requests:
            _, call, _ = self._requests.popleft()
            self._fail(call, 'the service was destroyed')
        if remote:
            bridge.call('destroy', id=self._handle)
