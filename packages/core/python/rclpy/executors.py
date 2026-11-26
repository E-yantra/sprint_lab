"""Executors. The browser has no threads: callbacks run one at a time, ready
timers first, then messages and requests in arrival order, then tasks.
MultiThreadedExecutor is accepted and behaves the same."""
import inspect
import time

from simlab import bridge

from rclpy import _graph
from rclpy.context import get_default_context
from rclpy.task import Task


class ExternalShutdownException(Exception):
    """The context was shut down while spinning."""


class Executor:
    def __init__(self, *, context=None):
        self._context = context or get_default_context()
        self._nodes = []
        self._tasks = []
        self._is_shutdown = False

    @property
    def context(self):
        return self._context

    def add_node(self, node):
        if node in self._nodes:
            return False
        self._nodes.append(node)
        node._set_executor(self)
        return True

    def remove_node(self, node):
        if node in self._nodes:
            self._nodes.remove(node)
            if node.executor is self:
                node._set_executor(None)

    def get_nodes(self):
        return list(self._nodes)

    def wake(self):
        pass

    def shutdown(self, timeout_sec=None):
        self._is_shutdown = True
        for node in list(self._nodes):
            self.remove_node(node)
        return True

    def create_task(self, callback, *args, **kwargs):
        task = Task(callback, args, kwargs, executor=self)
        self._tasks.append(task)
        return task

    def spin(self):
        while self._context.ok() and not self._is_shutdown:
            self.spin_once()

    def spin_once(self, timeout_sec=None):
        work = self._wait_for_work(timeout_sec)
        if work is not None:
            work()

    def spin_until_future_complete(self, future, timeout_sec=None):
        if future._executor is None:
            future._set_executor(self)
        end = None if timeout_sec is None or timeout_sec < 0 else time.monotonic() + timeout_sec
        while self._context.ok() and not self._is_shutdown and not future.done():
            if end is None:
                self.spin_once()
                continue
            left = end - time.monotonic()
            if left <= 0:
                return
            self.spin_once(timeout_sec=left)

    def spin_once_until_future_complete(self, future, timeout_sec=None):
        if future._executor is None:
            future._set_executor(self)
        self.spin_once(timeout_sec)

    def _wait_for_work(self, timeout_sec):
        end = None if timeout_sec is None or timeout_sec < 0 else time.monotonic() + timeout_sec
        while True:
            events = bridge.take()
            _graph.route(events)
            work = self._ready_work()
            if work is not None:
                return work
            if events:
                # Something arrived without making work ready (e.g. a response that
                # completed a future): return, so the caller re-checks what it waits for,
                # as rclpy's executor wakes on a future's guard condition.
                return None
            if not self._context.ok() or self._is_shutdown:
                return None
            wait = 0.1
            if end is not None:
                wait = end - time.monotonic()
                if wait <= 0:
                    return None
            bridge.idle(min(wait, 0.1))

    def _ready_work(self):
        self._tasks = [t for t in self._tasks if not t.done()]
        for node in self._nodes:
            for timer in node.timers:
                if timer._is_ready_now():
                    return self._job(timer.callback_group, timer._call)
        best = None
        for node in self._nodes:
            for entity in node._incoming():
                seq = entity._first_seq()
                if seq is not None and (best is None or seq < best[0]):
                    best = (seq, entity)
        if best is not None:
            return self._job(best[1].callback_group, best[1]._take_and_run)
        for task in self._tasks:
            if task.ready():
                return self._job(None, task, is_task=True)
        return None

    def _job(self, group, fn, is_task=False):
        def run():
            previous = _graph.current
            _graph.current = (self, group)
            try:
                if is_task:
                    self._step(fn)
                    return
                result = fn()
                if inspect.iscoroutine(result):
                    task = Task(lambda: result, executor=self)
                    self._tasks.append(task)
                    self._step(task)
            finally:
                _graph.current = previous
        return run

    @staticmethod
    def _step(task):
        task()
        if task.done() and task.exception() is not None:
            raise task.exception()


class SingleThreadedExecutor(Executor):
    pass


class MultiThreadedExecutor(Executor):
    def __init__(self, num_threads=None, *, context=None):
        super().__init__(context=context)
        self._num_threads = num_threads or 1
