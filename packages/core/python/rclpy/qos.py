"""QoS profiles. Accepted and recorded (`ros2 topic info -v` shows them); delivery in the browser is always reliable and in order."""
from enum import IntEnum


class HistoryPolicy(IntEnum):
    SYSTEM_DEFAULT = 0
    KEEP_LAST = 1
    KEEP_ALL = 2
    UNKNOWN = 3


class ReliabilityPolicy(IntEnum):
    SYSTEM_DEFAULT = 0
    RELIABLE = 1
    BEST_EFFORT = 2
    UNKNOWN = 3
    BEST_AVAILABLE = 4


class DurabilityPolicy(IntEnum):
    SYSTEM_DEFAULT = 0
    TRANSIENT_LOCAL = 1
    VOLATILE = 2
    UNKNOWN = 3
    BEST_AVAILABLE = 4


class LivelinessPolicy(IntEnum):
    SYSTEM_DEFAULT = 0
    AUTOMATIC = 1
    MANUAL_BY_TOPIC = 3
    UNKNOWN = 4
    BEST_AVAILABLE = 5


QoSHistoryPolicy = HistoryPolicy
QoSReliabilityPolicy = ReliabilityPolicy
QoSDurabilityPolicy = DurabilityPolicy
QoSLivelinessPolicy = LivelinessPolicy


class QoSProfile:
    def __init__(self, *, history=None, depth=None, reliability=ReliabilityPolicy.RELIABLE,
                 durability=DurabilityPolicy.VOLATILE, **other_policies):
        if history is None and depth is None:
            raise ValueError('A QoSProfile needs a depth (or history=KEEP_ALL)')
        self.history = HistoryPolicy(history if history is not None else HistoryPolicy.KEEP_LAST)
        self.depth = 10 if depth is None else int(depth)
        self.reliability = ReliabilityPolicy(reliability)
        self.durability = DurabilityPolicy(durability)
        self.other_policies = other_policies

    def __eq__(self, other):
        return isinstance(other, QoSProfile) and (self.history, self.depth, self.reliability, self.durability) == (
            other.history, other.depth, other.reliability, other.durability)

    def __repr__(self):
        return (f'QoSProfile(history={self.history.name}, depth={self.depth}, '
                f'reliability={self.reliability.name}, durability={self.durability.name})')


qos_profile_system_default = QoSProfile(depth=10)
qos_profile_sensor_data = QoSProfile(depth=5, reliability=ReliabilityPolicy.BEST_EFFORT)
qos_profile_services_default = QoSProfile(depth=10)
qos_profile_parameters = QoSProfile(depth=1000)


def to_qos(qos_profile):
    """A QoSProfile from what create_publisher/create_subscription accept: a profile or a depth."""
    if isinstance(qos_profile, QoSProfile):
        return qos_profile
    if isinstance(qos_profile, int) and not isinstance(qos_profile, bool):
        return QoSProfile(depth=qos_profile)
    raise TypeError(f'Expected a QoSProfile or an int depth, got {type(qos_profile).__name__}')


def to_bridge(qos):
    """The profile as the page's graph records it."""
    return {
        'history': 'keep_all' if qos.history == HistoryPolicy.KEEP_ALL else 'keep_last',
        'depth': qos.depth,
        'reliability': 'best_effort' if qos.reliability == ReliabilityPolicy.BEST_EFFORT else 'reliable',
        'durability': 'transient_local' if qos.durability == DurabilityPolicy.TRANSIENT_LOCAL else 'volatile',
    }
