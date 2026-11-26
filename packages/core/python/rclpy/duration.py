"""rclpy.duration.Duration."""
from builtin_interfaces.msg import Duration as DurationMsg

S_TO_NS = 1_000_000_000


class Duration:
    def __init__(self, *, seconds=0, nanoseconds=0):
        self._nanoseconds = int(seconds * S_TO_NS) + int(nanoseconds)

    @property
    def nanoseconds(self):
        return self._nanoseconds

    def __repr__(self):
        return f'Duration(nanoseconds={self._nanoseconds})'

    def __eq__(self, other):
        return isinstance(other, Duration) and self._nanoseconds == other._nanoseconds

    def __hash__(self):
        return hash(self._nanoseconds)

    def _other(self, other):
        if not isinstance(other, Duration):
            raise TypeError("Can't compare duration with object of type: " + type(other).__name__)
        return other._nanoseconds

    def __lt__(self, other):
        return self._nanoseconds < self._other(other)

    def __le__(self, other):
        return self._nanoseconds <= self._other(other)

    def __gt__(self, other):
        return self._nanoseconds > self._other(other)

    def __ge__(self, other):
        return self._nanoseconds >= self._other(other)

    def to_msg(self):
        sec, nanosec = divmod(self._nanoseconds, S_TO_NS)
        return DurationMsg(sec=sec, nanosec=nanosec)

    @classmethod
    def from_msg(cls, msg):
        return cls(seconds=msg.sec, nanoseconds=msg.nanosec)
