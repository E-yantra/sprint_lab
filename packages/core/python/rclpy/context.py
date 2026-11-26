"""The rclpy context: init() starts it, shutdown() ends it."""


class Context:
    def __init__(self):
        self._ok = False
        self._on_shutdown = []

    def init(self, args=None, *, initialize_logging=True, domain_id=None):
        if self._ok:
            raise RuntimeError('Context.init() must only be called once')
        self._ok = True

    def ok(self):
        return self._ok

    def shutdown(self):
        if not self._ok:
            raise RuntimeError('Context must be initialized before it can be shutdown')
        self._shutdown()

    def try_shutdown(self):
        if self._ok:
            self._shutdown()

    def _shutdown(self):
        self._ok = False
        for callback in self._on_shutdown[:]:
            callback()

    def on_shutdown(self, callback):
        self._on_shutdown.append(callback)

    def get_domain_id(self):
        return 0


_default = Context()


def get_default_context():
    return _default


def _reset():
    global _default
    _default = Context()
