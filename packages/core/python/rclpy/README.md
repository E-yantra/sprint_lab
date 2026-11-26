# rclpy (browser shim)

## Overview
A browser-side reimplementation of ROS 2 Lyrical's `rclpy` (rclpy 10.0). Nodes,
publishers, subscriptions, services, clients, timers, parameters, executors and
actions all talk to the simulator's ROS graph in the page through
`simlab.bridge`, which posts operations to `src/python/host.ts` and receives
events back.

Three deliberate differences from real rclpy, stated in `__init__.py`:
callbacks run one at a time (there are no threads), node clocks follow sim time
(`use_sim_time` is true by default), and QoS settings are recorded but do not
change delivery.

## Interface
- `[__init__.py:init]`, `[__init__.py:shutdown]`, `[__init__.py:try_shutdown]`,
  `[__init__.py:ok]`, `[__init__.py:get_default_context]` — process lifecycle.
- `[__init__.py:create_node]`, `[__init__.py:spin]`, `[__init__.py:spin_once]`,
  `[__init__.py:spin_until_future_complete]`, `[__init__.py:get_global_executor]`
  — node creation and spinning; `spin*` add the node to the executor and remove
  it in a `finally`.
- `[__init__.py:_reset]` — clears the global executor, context, graph and logging
  state between runs.
- `[node.py:Node]` — the graph member: `create_publisher`, `create_subscription`,
  `create_timer`, `create_rate`, `create_client`, `create_service`, the matching
  `destroy_*` methods, `destroy_node`, graph queries (`get_topic_names_and_types`,
  `get_service_names_and_types`, `get_node_names`, `get_node_names_and_namespaces`,
  `count_publishers`, `count_subscribers`), and the parameter API
  (`declare_parameter`, `declare_parameters`, `undeclare_parameter`,
  `has_parameter`, `get_parameter`, `get_parameter_or`, `get_parameters`,
  `get_parameters_by_prefix`, `describe_parameter`, `describe_parameters`,
  `set_parameters`, `set_parameters_atomically`, `add_on_set_parameters_callback`,
  `remove_on_set_parameters_callback`, `add_post_set_parameters_callback`,
  `remove_post_set_parameters_callback`).
- `[node.py:_range_check]` — applies a descriptor's integer or floating-point
  range and step.
- `[node.py:PARAM_REL_TOL]` — 1e-6 relative tolerance for float range checks.
- `[publisher.py:Publisher]` — `publish`, `get_subscription_count`,
  `assert_liveliness`, `wait_for_all_acked`, `destroy`; `handle`, `topic`,
  `topic_name`.
- `[publisher.py:type_name]` — `module.ClassName` for error messages.
- `[subscription.py:Subscription]` — `_enqueue`, `_take_and_run`, `destroy`;
  `handle`, `topic`, `topic_name`.
- `[service.py:Service]` — `_enqueue`, `_take_and_run`, `destroy`; `handle`,
  `service_name`.
- `[client.py:Client]` — `call_async`, `call`, `remove_pending_request`,
  `service_is_ready`, `wait_for_service`, `destroy`; `handle`, `srv_name`.
- `[timer.py:Timer]` — `cancel`, `reset`, `is_ready`, `is_canceled`,
  `time_since_last_call`, `time_until_next_call`, `destroy`, `clock`,
  `timer_period_ns` (settable).
- `[timer.py:Rate]` — `sleep`, `destroy`.
- `[executors.py:Executor]` — `add_node`, `remove_node`, `get_nodes`, `wake`,
  `shutdown`, `create_task`, `spin`, `spin_once`, `spin_until_future_complete`,
  `spin_once_until_future_complete`.
- `[executors.py:SingleThreadedExecutor]`, `[executors.py:MultiThreadedExecutor]`
  — both behave identically; `MultiThreadedExecutor` only records `num_threads`.
- `[executors.py:ExternalShutdownException]` — raised when the context shuts down
  while spinning.
- `[task.py:Future]` — `cancel`, `cancelled`, `done`, `result`, `exception`,
  `set_result`, `set_exception`, `add_done_callback`, `__await__`.
- `[task.py:Task]` — a callback or coroutine stepped by the executor:
  `executing`, `ready`, `__call__`.
- `[clock.py:Clock]` — `now`, `sleep_until`, `sleep_for`, `clock_type`.
- `[clock.py:ROSClock]` — follows `bridge.sim_time()` while
  `ros_time_is_active`; `_set_ros_time_is_active`.
- `[clock_type.py:ClockType]` — `UNINITIALIZED`, `ROS_TIME`, `SYSTEM_TIME`,
  `STEADY_TIME`.
- `[time.py:Time]` — `nanoseconds`, `clock_type`, `seconds_nanoseconds`,
  `to_msg`, `from_msg`, arithmetic and comparisons.
- `[duration.py:Duration]` — `nanoseconds`, `to_msg`, `from_msg`, comparisons.
- `[context.py:Context]` — `init`, `ok`, `shutdown`, `try_shutdown`,
  `on_shutdown`, `get_domain_id`; `[context.py:get_default_context]`.
- `[callback_groups.py:CallbackGroup]` — `add_entity`, `has_entity`,
  `can_execute` (always `True`); `MutuallyExclusiveCallbackGroup` and
  `ReentrantCallbackGroup` are empty subclasses.
- `[qos.py:QoSProfile]` — `history`, `depth`, `reliability`, `durability`,
  `other_policies`; `[qos.py:to_qos]`, `[qos.py:to_bridge]`; the policies
  `HistoryPolicy`, `ReliabilityPolicy`, `DurabilityPolicy`, `LivelinessPolicy`
  and the profiles `qos_profile_system_default`, `qos_profile_sensor_data`,
  `qos_profile_services_default`, `qos_profile_parameters`.
- `[parameter.py:Parameter]` — `name`, `type_`, `value`, `get_parameter_value`,
  `to_parameter_msg`, `from_parameter_msg`; `[parameter.py:Parameter.Type]` with
  `from_parameter_value` and `check`; `[parameter.py:parameter_value_to_python]`.
- `[parameter_service.py:ParameterService]` — creates `~/describe_parameters`,
  `~/get_parameter_types`, `~/get_parameters`, `~/list_parameters`,
  `~/set_parameters`, `~/set_parameters_atomically`.
- `[logging.py:RcutilsLogger]` — `debug`, `info`, `warning`/`warn`, `error`,
  `fatal`, `log`, `get_child`, `set_level`, `get_effective_level`,
  `is_enabled_for`; `[logging.py:LoggingSeverity]`, `[logging.py:get_logger]`,
  `[logging.py:set_logger_level]`, `[logging.py:get_logger_effective_level]`,
  `[logging.py:get_logging_severity_from_string]`.
- `[exceptions.py]` — `NotInitializedException`, `ROSInterruptException`,
  `ParameterException` and its subclasses (`ParameterNotDeclaredException`,
  `ParameterAlreadyDeclaredException`, `InvalidParameterException`,
  `InvalidParameterValueException`, `ParameterImmutableException`,
  `ParameterUninitializedException`).
- `[_graph.py]` — the routing tables `subscriptions`, `services`, `calls`,
  `feedback_routes`, `warned`, `current`; `next_seq`, `new_call_id`, `route`,
  `reset`, `wait_for_response`, `single_threaded`, `warn_once`,
  `warn_if_deadlock`, and the warning texts `DEADLOCK`, `NO_SPIN`, `RATE`,
  `BLOCKING_CANCEL`.
- action: [./action/README.md](./action/README.md) — `ActionClient`,
  `ActionServer` and their goal handles.

## Invariants
- `[node.py:Node.__init__]` raises `NotInitializedException` when the context is
  not `ok()`, and always declares `use_sim_time` as `True`.
- `[node.py:_check_type]` raises `TypeError` unless the class carries a string
  `_type`, so a message/service/action class is required.
- `[node.py:Node.declare_parameters]` raises `TypeError` for a bare name,
  `ValueError` for a `NOT_SET` static type or a `dynamic_typing` descriptor with
  an explicit type, `ParameterAlreadyDeclaredException` for a duplicate, and
  `InvalidParameterValueException` when a range check or on-set callback fails.
- `[node.py:Node.undeclare_parameter]` raises `ParameterNotDeclaredException`
  for an unknown name and `ParameterImmutableException` for a read-only one.
- `[node.py:Node.get_parameter]` raises `ParameterUninitializedException` for a
  `NOT_SET` static parameter and `ParameterNotDeclaredException` when undeclared
  parameters are not allowed.
- `[node.py:Node._static_check]` refuses read-only parameters and type changes
  on a non-dynamic descriptor.
- `[node.py:Node._check_with_callbacks]` raises `TypeError` unless an on-set
  callback returns a `SetParametersResult`.
- `[node.py:Node._after_set]` toggles the clock's ROS time only for a `BOOL`
  `use_sim_time`.
- `[node.py:Node.destroy_node]` is idempotent (`_destroyed` guard) and destroys
  every entity locally before calling `destroy_node` on the page.
- `[node.py:Node.destroy_timer]` returns `False` for an unknown timer.
- `[publisher.py:Publisher.publish]` raises `TypeError` for the wrong message
  type and `RuntimeError` after destruction.
- `[publisher.py:Publisher._destroy]` is idempotent.
- `[subscription.py:Subscription.__init__]` raises `NotImplementedError` for
  `raw=True`; the queue keeps the newest `depth` messages, or all of them under
  `KEEP_ALL`.
- `[service.py:Service._respond]` raises `TypeError` when the callback does not
  return the declared response type.
- `[service.py:Service._destroy]` fails every queued request with "the service
  was destroyed".
- `[client.py:Client.call_async]` raises `TypeError` for the wrong request type.
- `[client.py:Client.call]` raises `TimeoutError` when no response arrives in
  `timeout_sec`.
- `[timer.py:Timer._is_ready_now]` re-arms when the clock goes backwards (a sim
  reset); `[timer.py:Timer._call]` skips missed periods when it falls behind.
- `[timer.py:Rate.__init__]` raises `ValueError` for a non-positive frequency;
  `[timer.py:Rate.sleep]` raises `RuntimeError` after `destroy()` and
  `ROSInterruptException` when the context shuts down.
- `[time.py:Time.__init__]` rejects negative seconds/nanoseconds, a non-`ClockType`
  clock type, and totals of 2**63 ns or more; comparisons and subtraction across
  clock types raise `TypeError`.
- `[duration.py:Duration._other]` raises `TypeError` when compared with a
  non-`Duration`.
- `[clock.py:Clock.__init__]` raises `TypeError` for a non-`ClockType`;
  `[clock.py:Clock.sleep_until]` raises `TypeError` for a non-`Time` and
  `ValueError` for a mismatched clock type.
- `[context.py:Context.init]` raises `RuntimeError` if called twice;
  `[context.py:Context.shutdown]` raises `RuntimeError` if not initialized.
- `[qos.py:QoSProfile.__init__]` raises `ValueError` without a depth or
  `history=KEEP_ALL`; `[qos.py:to_qos]` raises `TypeError` for anything but a
  profile or an int depth.
- `[parameter.py:Parameter.__init__]` raises `TypeError` for a non-`Parameter.Type`
  and `ValueError` when the type and value disagree.
- `[logging.py:RcutilsLogger.get_child]` raises `ValueError` for an empty name.
- `[executors.py:Executor.add_node]` returns `False` for an already-added node.
- `[executors.py:Executor._ready_work]` orders work: ready timers first, then
  queued messages/requests by sequence, then ready tasks.
- `[executors.py:Executor._wait_for_work]` returns as soon as any event arrives,
  even if it made no work ready, so a waiting future is re-checked.
- `[task.py:Task.__call__]` is a no-op when done, executing, or not ready.
- `[_graph.py:_arrived]` enqueues a message the moment it arrives, so the queue
  keeps only the newest `depth` even when nothing spins.
- `[_graph.py:wait_for_response]` runs only queued service requests and ready
  tasks, never timers or subscriptions, so it cannot re-enter the caller.
- `[_graph.py:_call_id]` is never reset, so a late response from an earlier run
  cannot match a new call.

## Side Effects
- `[__init__.py:_msgs.install]` installs the ROS interface importer at import time.
- `[node.py:Node.__init__]` calls `bridge.call('node', ...)` to join the page's
  graph and, unless disabled, creates a `ParameterService` (six services).
- `[node.py:Node.destroy_node]` calls `bridge.call('destroy_node', ...)`.
- `[node.py:Node.get_topic_names_and_types]` / `get_service_names_and_types` /
  `get_node_names` / `count_publishers` / `count_subscribers` query the page.
- `[publisher.py:Publisher.__init__]` and `[subscription.py:Subscription.__init__]`
  call `bridge.call('publisher'|'subscription', ...)`; `publish` sends a
  `publish` operation with the message as JSON.
- `[service.py:Service.__init__]` calls `bridge.call('service', ...)` and
  registers itself in `_graph.services`; `_respond`/`_fail` send `respond`.
- `[client.py:Client.__init__]` calls `bridge.call('client', ...)`;
  `call_async` sends a `request` operation and registers the future in
  `_graph.calls`.
- `[client.py:Client.wait_for_service]` polls with `bridge.idle(0.05)`.
- `[clock.py:Clock.sleep_until]` blocks through `bridge.idle`, running no callbacks.
- `[clock.py:ROSClock._now_ns]` reads `bridge.sim_time()`.
- `[logging.py:RcutilsLogger._log]` sends a `log` operation for node loggers and
  prints to stderr for others; `once`, `skip_first` and `throttle_duration_sec`
  are tracked in module-level sets/dicts.
- `[executors.py:Executor._wait_for_work]` drains the bridge with `bridge.take()`
  and idles in 0.1 s slices.
- `[_graph.py:bridge.set_sink]` claims the `msg` event kind at import time.
- `[_graph.py:warn_if_deadlock]` logs a one-time warning when a sync call would
  deadlock on real ROS 2.
- `[__init__.py:_reset]` clears the global executor, context, graph tables and
  logging state.

## Verification
- Run: `npm test`
