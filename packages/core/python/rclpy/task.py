"""Futures and tasks, as in rclpy: async callbacks run as tasks on the executor."""
import inspect


class Future:
    def __init__(self, *, executor=None):
        self._state = 'pending'
        self._result = None
        self._exception = None
        self._callbacks = []
        self._waiters = []  # tasks awaiting this future (woken directly, not scheduled)
        self._executor = executor

    def __await__(self):
        while not self.done():
            yield self
        return self.result()

    def cancel(self):
        if self._state == 'pending':
            self._state = 'cancelled'
            self._complete()

    def cancelled(self):
        return self._state == 'cancelled'

    def done(self):
        return self._state != 'pending'

    def result(self):
        if self._exception is not None:
            raise self._exception
        return self._result

    def exception(self):
        return self._exception

    def set_result(self, result):
        self._result = result
        self._state = 'finished'
        self._complete()

    def set_exception(self, exception):
        self._exception = exception
        self._state = 'finished'
        self._complete()

    def add_done_callback(self, callback):
        if self.done():
            self._schedule(callback)
        else:
            self._callbacks.append(callback)

    def _set_executor(self, executor):
        self._executor = executor

    def _complete(self):
        for wake in self._waiters:
            wake()
        self._waiters.clear()
        callbacks, self._callbacks = self._callbacks, []
        for callback in callbacks:
            self._schedule(callback)

    def _schedule(self, callback):
        if self._executor is not None:
            self._executor.create_task(callback, self)
        else:
            callback(self)


class Task(Future):
    """A callback, or a coroutine, run step by step by the executor."""

    def __init__(self, handler, args=None, kwargs=None, executor=None):
        super().__init__(executor=executor)
        self._handler = handler
        self._args = args or ()
        self._kwargs = kwargs or {}
        self._coro = None
        self._ready = True
        self._executing = False

    def __call__(self):
        if self.done() or self._executing or not self._ready:
            return
        self._executing = True
        self._ready = False
        try:
            if self._coro is None:
                result = self._handler(*self._args, **self._kwargs)
                if not inspect.iscoroutine(result):
                    self.set_result(result)
                    return
                self._coro = result
            try:
                awaited = self._coro.send(None)
            except StopIteration as stop:
                self.set_result(stop.value)
                return
            if isinstance(awaited, Future) and not awaited.done():
                awaited._waiters.append(self._wake)
            else:
                self._ready = True
        except Exception as error:  # noqa: BLE001 - kept on the task; the executor re-raises it
            self.set_exception(error)
        finally:
            self._executing = False

    def executing(self):
        return self._executing

    def ready(self):
        return self._ready and not self.done()

    def _wake(self):
        self._ready = True
