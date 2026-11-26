"""rclpy.subscription.Subscription: messages queue (keeping the newest `depth`) until the executor runs the callback."""
from collections import deque

from simlab import bridge, msgs

from rclpy import _graph
from rclpy.qos import HistoryPolicy, to_bridge


class Subscription:
    def __init__(self, node, msg_type, topic, callback, qos_profile, callback_group, raw):
        if raw:
            raise NotImplementedError('raw subscriptions are not available in the browser')
        info = bridge.call('subscription', node=node.handle, topic=topic, type=msg_type._type, qos=to_bridge(qos_profile))
        self._handle = info['id']
        self._topic = info['name']
        self.msg_type = msg_type
        self.callback = callback
        self.callback_group = callback_group
        self.qos_profile = qos_profile
        self._node = node
        keep_all = qos_profile.history == HistoryPolicy.KEEP_ALL
        self._queue = deque(maxlen=None if keep_all else max(1, qos_profile.depth))
        callback_group.add_entity(self)
        _graph.subscriptions[self._handle] = self

    @property
    def handle(self):
        return self._handle

    @property
    def topic(self):
        return self._topic

    @property
    def topic_name(self):
        return self._topic

    def _enqueue(self, data):
        self._queue.append((_graph.next_seq(), data))

    def _first_seq(self):
        return self._queue[0][0] if self._queue else None

    def _take_and_run(self):
        _, data = self._queue.popleft()
        return self.callback(msgs.from_dict(self.msg_type, data))

    def destroy(self):
        return self._node.destroy_subscription(self)

    def _destroy(self, remote=True):
        if _graph.subscriptions.pop(self._handle, None) is None:
            return
        self._queue.clear()
        if remote:
            bridge.call('destroy', id=self._handle)
