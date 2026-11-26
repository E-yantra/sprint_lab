"""rclpy.publisher.Publisher."""
from simlab import bridge, msgs

from rclpy.qos import to_bridge


def type_name(cls):
    return f'{cls.__module__}.{cls.__name__}'


class Publisher:
    def __init__(self, node, msg_type, topic, qos_profile):
        info = bridge.call('publisher', node=node.handle, topic=topic, type=msg_type._type, qos=to_bridge(qos_profile))
        self._handle = info['id']
        self._topic = info['name']
        self.msg_type = msg_type
        self.qos_profile = qos_profile
        self._node = node
        self._destroyed = False

    @property
    def handle(self):
        return self._handle

    @property
    def topic(self):
        return self._topic

    @property
    def topic_name(self):
        return self._topic

    def publish(self, msg):
        if not isinstance(msg, self.msg_type):
            raise TypeError(f'Expected {type_name(self.msg_type)}, got {type_name(type(msg))}')
        if self._destroyed:
            raise RuntimeError('cannot use Destroyable because destruction was requested')
        bridge.send({'op': 'publish', 'pub': self._handle, 'data': msgs.to_dict(msg)})

    def get_subscription_count(self):
        return bridge.call('subscription_count', id=self._handle)

    def assert_liveliness(self):
        pass

    def wait_for_all_acked(self, timeout=None):
        return True

    def destroy(self):
        return self._node.destroy_publisher(self)

    def _destroy(self, remote=True):
        if self._destroyed:
            return
        self._destroyed = True
        if remote:
            bridge.call('destroy', id=self._handle)
