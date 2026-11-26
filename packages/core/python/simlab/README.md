# simlab

## Overview
The browser Python worker's runtime helpers. `bridge.py` is the worker's link to
the page's ROS graph (`src/python/host.ts`): `send()` posts an operation, and
everything the page sends back (replies, messages, service requests and
responses) arrives in an inbox and waits in `_pending` until someone takes it.
`msgs.py` builds ROS 2 message, service and action classes from
`interfaces.json` and installs an importer so `from std_msgs.msg import String`
works as on real ROS 2. `runner.py` runs a participant's program and reports the
outcome to the page.

## Interface
- `[bridge.py:send]` — post an operation as JSON; non-finite floats travel as
  `{"$nonfinite": "NaN"}`.
- `[bridge.py:call]` — ask the page to run a graph function and wait for its
  reply, leaving other events queued.
- `[bridge.py:poll_now]`, `[bridge.py:idle]`, `[bridge.py:take]`,
  `[bridge.py:take_matching]`, `[bridge.py:take_where]` — inbox access.
- `[bridge.py:set_sink]` — route events of given kinds straight to a handler.
- `[bridge.py:add_background]`, `[bridge.py:remove_background]`,
  `[bridge.py:run_background]` — background loops that run while the program waits.
- `[bridge.py:sim_time]`, `[bridge.py:count_dropped]`, `[bridge.py:reset]`.
- `[bridge.py:BridgeError]` — the page refused a request.
- `[msgs.py:Message]` — base class of generated messages: `get_fields_and_field_types`,
  `__eq__`, `__repr__`, `__setattr__` type checking.
- `[msgs.py:Service]`, `[msgs.py:Action]` — base classes carrying
  `Request`/`Response` and `Goal`/`Result`/`Feedback`/`Impl`.
- `[msgs.py:message_class]`, `[msgs.py:service_class]`, `[msgs.py:action_class]`,
  `[msgs.py:interface_class]` — build (and cache) a class from the registry.
- `[msgs.py:registry]` — the parsed `interfaces.json`.
- `[msgs.py:to_dict]`, `[msgs.py:from_dict]` — message ↔ page JSON.
- `[msgs.py:install]` — make the ROS interface packages importable (idempotent).
- `[runner.py:run]` — run `HOME/main` as `__main__`; returns
  `{'ok', 'stopped', 'error'?}`.
- `[runner.py:describe]` — the error as the participant should see it, trimmed to
  their files.
- `[runner.py:HOME]` — `/home/pyodide`.
- `[runner.py:_sleep]` — a `time.sleep` that Stop can interrupt.
- `[runner.py:_forget_modules]`, `[runner.py:_reset_paho]`,
  `[runner.py:_reset_rclpy]` — clear state from an earlier run.

## Invariants
- `[msgs.py:_check_scalar]` enforces rosidl's rules: an `int` is not a `float`
  (raises `AssertionError` with a "write 1.0, not 1" hint), integers must fall in
  the type's range, and nested fields must be instances of the declared class.
- `[msgs.py:_check]` requires `array.array` sequences to carry the matching
  typecode, fixed arrays to be `numpy.ndarray` with the right dtype and size,
  bounded sequences to respect `max`, and fixed arrays to have exactly `size`
  elements.
- `[msgs.py:Message.__init__]` raises `TypeError` for an unknown field name.
- `[msgs.py:Message.__setattr__]` raises `AttributeError` for an unknown field.
- `[msgs.py:Message.__hash__]` is `None`, so messages are unhashable.
- `[msgs.py:message_class]` / `service_class` / `action_class` raise `TypeError`
  for a type missing from the registry.
- `[msgs.py:install]` is idempotent: the importer is appended only once.
- `[bridge.py:run_background]` never nests: a callback that sleeps does not
  re-enter the background loops.
- `[bridge.py:idle]` clamps its wait to 0–60 000 ms.
- `[bridge.py:call]` raises `TypeError` for `MessageError` and `ValueError` for
  `RosNameError`, otherwise `BridgeError`.
- `[runner.py:_sleep]` raises `ValueError` for a negative duration and runs
  background loops even for `sleep(0)`.
- `[runner.py:run]` maps `KeyboardInterrupt` to `stopped: True`, a non-zero
  `SystemExit` to `ok: False` with an error, and any other exception to
  `ok: False` with `describe(e)`.

## Side Effects
- `[bridge.py:send]` writes to the page through `_simlab.send`.
- `[bridge.py:_pull]` reads `_simlab.poll(ms)` and appends unclaimed events to
  `_pending`.
- `[bridge.py:count_dropped]` calls `_simlab.dropped(n)`.
- `[bridge.py:sim_time]` reads `_simlab.sim_time()`.
- `[bridge.py:reset]` clears `_pending` and `_background`.
- `[msgs.py:registry]` reads `interfaces.json` from the package directory once
  and caches it.
- `[msgs.py:install]` appends `_Importer` to `sys.meta_path`.
- `[runner.py:run]` replaces `time.sleep`, installs SIGUSR1 (flush) and SIGINT
  (default handler) handlers, calls `msgs.install()`, resets the bridge, forgets
  modules, resets rclpy and paho, `chdir`s to `HOME`, inserts `HOME` on
  `sys.path`, and sets line buffering on stdout/stderr.
- `[runner.py:run]` flushes stdout/stderr in its `finally` block.

## Verification
- Run: `npm test`
