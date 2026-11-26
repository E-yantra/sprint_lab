"""The worker's link to the page's ROS graph (src/python/host.ts).

send() posts an operation to the page. Everything the page sends back
(replies, messages, service requests and responses) arrives in the inbox
and waits in `_pending` until someone takes it: call() takes its own reply,
the executor takes the rest. idle() blocks until the page writes something
or the sim clock ticks.
"""
import json
import math

import _simlab

_pending = []
_sinks = {}  # event kind -> handler: such events go straight to their owner, never into _pending
_next_id = 0


class BridgeError(RuntimeError):
    """The page refused a request (a type clash on a topic, a destroyed node, ...)."""


_ERRORS = {'MessageError': TypeError, 'RosNameError': ValueError}


# JSON has no NaN or infinities; across the bridge they travel as {"$nonfinite": "NaN"} (src/python/nonfinite.ts).
_NONFINITE = '$nonfinite'


def _mark(value):
    if isinstance(value, float) and not math.isfinite(value):
        return {_NONFINITE: 'NaN' if math.isnan(value) else ('Infinity' if value > 0 else '-Infinity')}
    if isinstance(value, dict):
        return {k: _mark(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_mark(v) for v in value]
    return value


def _unmark(obj):
    if len(obj) == 1 and _NONFINITE in obj:
        return float(obj[_NONFINITE])
    return obj


def send(op):
    try:
        text = json.dumps(op, allow_nan=False)
    except ValueError:
        text = json.dumps(_mark(op), allow_nan=False)
    _simlab.send(text)


def count_dropped(n):
    """Count messages a client dropped, where the page reads them even after a forced stop."""
    _simlab.dropped(n)


def sim_time():
    """Simulation time in seconds, as last written by the page."""
    return _simlab.sim_time()


def set_sink(kinds, handler):
    """Deliver events of these kinds to `handler` as they arrive (e.g. MQTT to paho), so other readers never take them."""
    for kind in kinds:
        _sinks[kind] = handler


def _pull(ms):
    text = _simlab.poll(ms)
    if text != '[]':
        events = json.loads(text, object_hook=_unmark) if f'"{_NONFINITE}"' in text else json.loads(text)
        for event in events:
            sink = _sinks.get(event['t'])
            if sink is None:
                _pending.append(event)
            else:
                sink(event)


def poll_now():
    """Read what the page has written so far, without waiting."""
    _pull(0)


def idle(seconds):
    """Block until the page writes something or the sim clock ticks, at most `seconds` (wall time)."""
    run_background()
    _pull(max(0, min(int(seconds * 1000), 60_000)))


def take():
    """All events that have arrived, oldest first."""
    _pull(0)
    events = _pending[:]
    _pending.clear()
    return events


def take_matching(match):
    """The first event `match` accepts, leaving the others queued in order; None if none has arrived."""
    _pull(0)
    for i, event in enumerate(_pending):
        if match(event):
            return _pending.pop(i)
    return None


def call(fn, **args):
    """Ask the page to do something on the graph and wait for its answer (other events stay queued)."""
    global _next_id
    _next_id += 1
    rid = _next_id
    send({'op': 'call', 'id': rid, 'fn': fn, 'args': args})
    while True:
        event = take_matching(lambda e: e['t'] == 'reply' and e['id'] == rid)
        if event is not None:
            break
        idle(1.0)
    if event['ok']:
        return event['value']
    error = event['error']
    raise _ERRORS.get(error['type'], BridgeError)(error['message'])


def reset():
    """Forget events left over from an earlier run."""
    _pull(0)
    _pending.clear()
    _background.clear()


_background = []  # callables that run while the program waits (paho clients after loop_start())
_in_background = False


def take_where(match):
    """Every queued event `match` accepts (oldest first), leaving the others queued in order."""
    _pull(0)
    taken = [e for e in _pending if match(e)]
    if taken:
        _pending[:] = [e for e in _pending if not match(e)]
    return taken


def add_background(fn):
    if fn not in _background:
        _background.append(fn)


def remove_background(fn):
    if fn in _background:
        _background.remove(fn)


def run_background():
    """Run the background loops once (never nested: a callback that sleeps does not re-enter them)."""
    global _in_background
    if _in_background or not _background:
        return
    _in_background = True
    try:
        for fn in list(_background):
            fn()
    finally:
        _in_background = False
