# rclpy.action

## Overview
The ROS 2 action layer for the browser, built from services and topics exactly
as `rcl` builds it: `<name>/_action/send_goal`, `cancel_goal`, `get_result`,
`feedback` and `status`. `ActionClient` drives those five endpoints from the
caller side; `ActionServer` serves them and owns the goal state machine.

Because the browser has one thread, the client's synchronous helpers
(`send_goal`, `get_result`, `cancel_goal`) wait through
`rclpy._graph.wait_for_response`, which runs only the work that can produce the
response (queued service requests and ready tasks) and delivers this goal's
feedback directly instead of through the executor.

## Interface
- `[client.py:ActionClient]` — `send_goal_async`, `send_goal`,
  `server_is_ready`, `wait_for_server`, `destroy`; owns the goal, cancel and
  result clients plus the feedback and status subscriptions.
- `[client.py:ClientGoalHandle]` — `goal_id`, `stamp`, `accepted`, `status`,
  `cancel_goal`, `cancel_goal_async`, `get_result`, `get_result_async`.
- `[server.py:ActionServer]` — `destroy`; constructor takes `execute_callback`,
  `goal_callback`, `handle_accepted_callback`, `cancel_callback` and
  `result_timeout`.
- `[server.py:ServerGoalHandle]` — `request`, `goal_id`, `status`, `is_active`,
  `is_cancel_requested`, `execute`, `publish_feedback`, `succeed`, `abort`,
  `canceled`.
- `[server.py:GoalResponse]` — `REJECT` = 1, `ACCEPT` = 2.
- `[server.py:CancelResponse]` — `REJECT` = 1, `ACCEPT` = 2.
- `[server.py:default_goal_callback]` — accepts every goal.
- `[server.py:default_handle_accepted_callback]` — calls `goal_handle.execute()`.
- `[server.py:default_cancel_callback]` — rejects every cancel request.
- `[server.py:KEEP_ENDED]` — 100 finished results kept per server.
- `[__init__.py]` re-exports `ActionClient`, `ActionServer`, `CancelResponse`,
  `ClientGoalHandle`, `GoalResponse`, `ServerGoalHandle`.

## Invariants
- `[client.py:ActionClient._goal_request]` raises `TypeError` unless `goal` is an
  instance of `action_type.Goal`.
- `[client.py:ActionClient.send_goal]` returns `None` when the goal is rejected,
  otherwise the `GetResult` response.
- `[client.py:ClientGoalHandle.__init__]` starts at `STATUS_ACCEPTED` when the
  goal was accepted and `STATUS_UNKNOWN` otherwise.
- `[client.py:ActionClient._ended]` schedules `_forget` as an executor task so
  feedback queued before the result is still delivered first.
- `[client.py:ActionClient._get_result_async]` updates the handle from a waiter
  that runs before any user done-callback.
- `[server.py:ServerGoalHandle._end]` enforces the transition table: `SUCCEEDED`
  and `ABORTED` require `EXECUTING` or `CANCELING`; `CANCELED` requires
  `CANCELING`; anything else raises `RuntimeError`.
- `[server.py:ServerGoalHandle.publish_feedback]` raises `TypeError` for the
  wrong feedback type and publishes only while `is_active`.
- `[server.py:ServerGoalHandle.is_cancel_requested]` calls `_serve_cancels()`
  first, so a blocking execute callback still hears about cancels.
- `[server.py:ActionServer._run_execute]` aborts a goal left active after the
  callback returns, and raises `TypeError` when the callback does not return an
  `action_type.Result`.
- `[server.py:ActionServer._on_cancel]` answers `ERROR_UNKNOWN_GOAL_ID` for an
  unknown id, `ERROR_GOAL_TERMINATED` when nothing is cancelable, and
  `ERROR_REJECTED` when every cancel callback rejects.
- `[server.py:ActionServer._finish]` keeps at most `KEEP_ENDED` results, evicting
  the oldest.
- `[server.py:ActionServer._run_later]` raises `RuntimeError` when the node has
  no executor and the callback is a coroutine.

## Side Effects
- `[client.py:ActionClient.__init__]` creates three service clients and two
  subscriptions on the node, registering them in the page's graph.
- `[client.py:ActionClient._goal_request]` generates a random 16-byte UUID via
  `os.urandom` when no `goal_uuid` is given.
- `[client.py:ActionClient._call_sync]` registers a feedback route on
  `_graph.feedback_routes` for the duration of the wait.
- `[server.py:ActionServer.__init__]` creates three services and two publishers
  (`feedback` at depth 10, `status` at depth 1 with `TRANSIENT_LOCAL`).
- `[server.py:ActionServer._publish_status]` publishes a `GoalStatusArray` for
  every goal the server knows.
- `[server.py:ActionServer._serve_cancels]` pulls `req` events straight out of
  the bridge with `bridge.take_matching`, bypassing the executor.
- `[server.py:ActionServer._run_execute]` logs the error and prints the trimmed
  traceback to stderr when the execute callback raises.

## Verification
- Run: `npm test`
