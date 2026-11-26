"""Clocks. A node's clock is a ROSClock: with use_sim_time (true by default in the browser) it follows the simulation."""
import time as _time

from simlab import bridge

from rclpy.clock_type import ClockType
from rclpy.time import Time

__all__ = ['Clock', 'ClockType', 'ROSClock']


class Clock:
    def __init__(self, *, clock_type=ClockType.SYSTEM_TIME):
        if not isinstance(clock_type, ClockType):
            raise TypeError('Clock type must be a ClockType enum')
        self._clock_type = clock_type

    @property
    def clock_type(self):
        return self._clock_type

    def __repr__(self):
        return f'Clock(clock_type={self._clock_type.name})'

    def _now_ns(self):
        if self._clock_type == ClockType.STEADY_TIME:
            return _time.monotonic_ns()
        return _time.time_ns()

    def now(self):
        return Time(nanoseconds=self._now_ns(), clock_type=self._clock_type)

    def sleep_until(self, until, context=None):
        """Block until this clock reaches `until` (runs no callbacks); False if the context shuts down first."""
        from rclpy.context import get_default_context

        context = context or get_default_context()
        if not isinstance(until, Time):
            raise TypeError('Time object expected')
        if until.clock_type != self._clock_type:
            raise ValueError("until's clock type does not match this clock's type")
        while self._now_ns() < until.nanoseconds:
            if not context.ok():
                return False
            left = (until.nanoseconds - self._now_ns()) / 1e9
            bridge.idle(min(max(left, 0.001), 0.1))
        return True

    def sleep_for(self, rel, context=None):
        return self.sleep_until(self.now() + rel, context)


class ROSClock(Clock):
    def __init__(self):
        super().__init__(clock_type=ClockType.ROS_TIME)
        self._ros_time_is_active = True  # use_sim_time is true by default in the browser

    @property
    def ros_time_is_active(self):
        return self._ros_time_is_active

    def _set_ros_time_is_active(self, enabled):
        self._ros_time_is_active = bool(enabled)

    def _now_ns(self):
        if self._ros_time_is_active:
            return int(round(bridge.sim_time() * 1e9))
        return _time.time_ns()
