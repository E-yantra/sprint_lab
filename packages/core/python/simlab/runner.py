"""Runs a participant's program; the worker (src/python/worker-core.ts) calls run() for every Run."""
import os
import runpy
import signal
import sys
import time
import traceback

import _simlab
from simlab import bridge

HOME = '/home/pyodide'


def _sleep(seconds):
    """time.sleep that Stop can interrupt: waits in short slices (Pyodide's own sleep busy-waits and ignores Stop)."""
    if seconds < 0:
        raise ValueError('sleep length must be non-negative')
    end = time.monotonic() + seconds
    while True:
        bridge.run_background()  # even sleep(0) gives loop_start() clients a turn
        left = end - time.monotonic()
        if left <= 0:
            return
        _simlab.wait(min(left, 0.05) * 1000)


def run(main):
    """Run HOME/main as __main__; returns {'ok', 'stopped', 'error'?} for the page."""
    try:
        from simlab import bridge, msgs

        time.sleep = _sleep
        # The runtime sends SIGUSR1 every 100 ms: flush buffered output, even inside a busy loop.
        signal.signal(signal.SIGUSR1, lambda signum, frame: _simlab.flush())
        # Stop is SIGINT: a handler an earlier program installed must not swallow it.
        signal.signal(signal.SIGINT, signal.default_int_handler)
        msgs.install()
        bridge.reset()
        _forget_modules()
        _reset_rclpy()
        _reset_paho()
        os.chdir(HOME)
        if HOME not in sys.path:
            sys.path.insert(0, HOME)
        sys.stdout.reconfigure(line_buffering=True)
        sys.stderr.reconfigure(line_buffering=True)
        runpy.run_path(os.path.join(HOME, main), run_name='__main__')
        result = {'ok': True, 'stopped': False}
    except KeyboardInterrupt:
        result = {'ok': True, 'stopped': True}
    except SystemExit as e:
        ok = e.code in (None, 0)
        result = {'ok': ok, 'stopped': False}
        if not ok:
            message = f'The program exited with code {e.code}'
            result['error'] = {'type': 'SystemExit', 'message': message, 'traceback': message}
    except BaseException as e:  # noqa: BLE001 - every error is reported to the participant
        result = {'ok': False, 'stopped': False, 'error': describe(e)}
    finally:
        _reset_rclpy()
        _reset_paho()
        sys.stdout.flush()
        sys.stderr.flush()
    return result


def describe(error):
    """The error as the participant should see it: a traceback trimmed to their files, and where it happened."""
    frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename.startswith(HOME + '/')]
    lines = ['Traceback (most recent call last):'] if frames else []
    for f in frames:
        lines.append(f'  File "{_short(f.filename)}", line {f.lineno}, in {f.name}')
        if f.line:
            lines.append(f'    {f.line.strip()}')
    lines.extend(part.rstrip('\n') for part in traceback.format_exception_only(type(error), error))
    where = {}
    if isinstance(error, SyntaxError) and (error.filename or '').startswith(HOME + '/'):
        where = {'file': _short(error.filename), 'line': error.lineno}
    elif frames:
        where = {'file': _short(frames[-1].filename), 'line': frames[-1].lineno}
    text = '\n'.join(lines).replace(HOME + '/', '')
    return {'type': type(error).__name__, 'message': str(error), 'traceback': text, **where}


def _short(path):
    return path[len(HOME) + 1:]


def _forget_modules():
    """Drop the participant's modules from an earlier run, so their edits take effect."""
    for name, module in list(sys.modules.items()):
        if (getattr(module, '__file__', None) or '').startswith(HOME + '/'):
            del sys.modules[name]


def _reset_paho():
    """Forget the previous run's MQTT clients."""
    client = sys.modules.get('paho.mqtt.client')
    if client is not None:
        client._reset()


def _reset_rclpy():
    rclpy = sys.modules.get('rclpy')
    if rclpy is not None:
        rclpy._reset()
