"""rclpy.timer: timers and rates on a clock (the node's clock follows sim time by default)."""
from rclpy.exceptions import ROSInterruptException
from rclpy.time import Time


class Timer:
    def __init__(self, callback, callback_group, timer_period_ns, clock, *, context=None, autostart=True, node=None):
        self.callback = callback
        self.callback_group = callback_group
        self._clock = clock
        self._node = node
        self._period = int(timer_period_ns)
        now = clock.now().nanoseconds
        self._last_now = now
        self._last_call = now
        self._next = now + self._period
        self._canceled = not autostart
        if callback_group is not None:
            callback_group.add_entity(self)

    @property
    def clock(self):
        return self._clock

    @property
    def timer_period_ns(self):
        return self._period

    @timer_period_ns.setter
    def timer_period_ns(self, value):
        self._period = int(value)
        self.reset()

    def is_canceled(self):
        return self._canceled

    def cancel(self):
        self._canceled = True

    def reset(self):
        self._canceled = False
        now = self._clock.now().nanoseconds
        self._last_now = now
        self._next = now + self._period

    def is_ready(self):
        return self._is_ready_now()

    def time_since_last_call(self):
        return self._clock.now().nanoseconds - self._last_call

    def time_until_next_call(self):
        return None if self._canceled else self._next - self._clock.now().nanoseconds

    def destroy(self):
        self._canceled = True
        if self._node is not None:
            self._node.destroy_timer(self)

    def _is_ready_now(self):
        if self._canceled:
            return False
        now = self._clock.now().nanoseconds
        if now < self._last_now:  # time went back (a sim reset): re-arm, as rclpy does
            self._next = now + self._period
        self._last_now = now
        return now >= self._next

    def _call(self):
        now = self._clock.now().nanoseconds
        self._last_call = now
        self._next += self._period
        if self._period > 0 and self._next <= now:  # fell behind: skip the missed calls
            self._next += ((now - self._next) // self._period + 1) * self._period
        return self.callback()


class Rate:
    """Sleeps to keep a loop at `frequency` on the node's clock. Runs no callbacks while it sleeps."""

    def __init__(self, frequency, clock, context, node=None):
        if frequency <= 0:
            raise ValueError('frequency must be > 0')
        self._period = int(1e9 / frequency)
        self._clock = clock
        self._context = context
        now = clock.now().nanoseconds
        self._last = now
        self._next = now + self._period
        self._destroyed = False
        self._node = node

    def sleep(self):
        if self._destroyed:
            raise RuntimeError('Rate has been destroyed')
        from rclpy import _graph

        if self._node is not None and _graph.single_threaded():
            _graph.warn_once(self._node, (id(self._node), 'rate.sleep'), _graph.RATE)
        now = self._clock.now().nanoseconds
        if now < self._last:
            self._next = now + self._period
        if now < self._next:
            until = Time(nanoseconds=self._next, clock_type=self._clock.clock_type)
            if not self._clock.sleep_until(until, self._context):
                raise ROSInterruptException()
        now = self._clock.now().nanoseconds
        self._next += self._period
        if self._next <= now:
            self._next = now + self._period
        self._last = now

    def destroy(self):
        self._destroyed = True
