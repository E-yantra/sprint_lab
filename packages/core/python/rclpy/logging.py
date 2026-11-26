"""rclpy.logging: node loggers publish to /rosout (shown in the terminal); other loggers print to stderr."""
import sys
import time
from enum import IntEnum

from simlab import bridge


class LoggingSeverity(IntEnum):
    UNSET = 0
    DEBUG = 10
    INFO = 20
    WARN = 30
    ERROR = 40
    FATAL = 50


_levels = {}
_once = set()
_skipped = set()
_throttle = {}


def _reset():
    _levels.clear()
    _once.clear()
    _skipped.clear()
    _throttle.clear()


def get_logger(name):
    return RcutilsLogger(name)


def set_logger_level(name, level):
    _levels[name] = LoggingSeverity(level)


def get_logger_effective_level(name):
    parts = name.split('.') if name else []
    while parts:
        level = _levels.get('.'.join(parts))
        if level:
            return level
        parts.pop()
    return _levels.get('') or LoggingSeverity.INFO


def get_logging_severity_from_string(text):
    return LoggingSeverity[text.upper()]


class RcutilsLogger:
    def __init__(self, name='', node_handle=None):
        self.name = name
        self._node = node_handle

    def get_child(self, name):
        if not name:
            raise ValueError('Child logger name must not be empty.')
        return RcutilsLogger(f'{self.name}.{name}' if self.name else name, self._node)

    def set_level(self, level):
        set_logger_level(self.name, level)

    def get_effective_level(self):
        return get_logger_effective_level(self.name)

    def is_enabled_for(self, severity):
        return LoggingSeverity(severity) >= self.get_effective_level()

    def log(self, message, severity, **kwargs):
        return self._log(message, LoggingSeverity(severity), kwargs, sys._getframe(1))

    def debug(self, message, **kwargs):
        return self._log(message, LoggingSeverity.DEBUG, kwargs, sys._getframe(1))

    def info(self, message, **kwargs):
        return self._log(message, LoggingSeverity.INFO, kwargs, sys._getframe(1))

    def warning(self, message, **kwargs):
        return self._log(message, LoggingSeverity.WARN, kwargs, sys._getframe(1))

    warn = warning

    def error(self, message, **kwargs):
        return self._log(message, LoggingSeverity.ERROR, kwargs, sys._getframe(1))

    def fatal(self, message, **kwargs):
        return self._log(message, LoggingSeverity.FATAL, kwargs, sys._getframe(1))

    def _log(self, message, severity, kwargs, frame):
        if not self.is_enabled_for(severity):
            return False
        key = (frame.f_code.co_filename, frame.f_lineno)
        if kwargs.get('skip_first') and key not in _skipped:
            _skipped.add(key)
            return False
        if kwargs.get('once'):
            if key in _once:
                return False
            _once.add(key)
        period = kwargs.get('throttle_duration_sec')
        if period:
            now = time.monotonic()
            last = _throttle.get(key)
            if last is not None and now - last < period:
                return False
            _throttle[key] = now
        text = str(message)
        if self._node is not None:
            bridge.send({'op': 'log', 'node': self._node, 'level': int(severity), 'name': self.name, 'text': text})
        else:
            print(f'[{severity.name}] [{time.time():.9f}] [{self.name}]: {text}', file=sys.stderr)
        return True
