# paho.mqtt (browser shim)

## Overview
A browser-side reimplementation of paho-mqtt 2.1's public API. The page has no
sockets and no threads, so `Client.connect()` always reaches the in-page MQTT
broker (`src/mqtt/broker.ts`) through `simlab.bridge`, whatever host and port
the program asks for. `loop_start()` does not spawn a thread; it registers a
background step that runs the client's callbacks whenever the program waits
(`time.sleep`, another client's loop, `bridge.idle`).

The package is split into the client itself (`client.py`), the paho enums
(`enums.py`), MQTT 5 properties (`properties.py`) and reason codes
(`reasoncodes.py`).

## Interface
- `[client.py:Client]` — the MQTT client: `connect`, `connect_async`,
  `reconnect`, `disconnect`, `is_connected`, `subscribe`, `unsubscribe`,
  `publish`, `message_callback_add`, `message_callback_remove`, `loop`,
  `loop_forever`, `loop_start`, `loop_stop`, plus the no-op configuration
  methods (`will_set`, `tls_set`, `enable_logger`, `max_inflight_messages_set`,
  `max_queued_messages_set`, `reconnect_delay_set`).
- `[client.py:MQTTMessage]` — a received message: `topic` (decoded UTF-8),
  `payload`, `qos`, `retain`, `timestamp`, `mid`, `info`, `properties`.
- `[client.py:MQTTMessageInfo]` — the handle `publish()` returns: `mid`, `rc`,
  `is_published()`, `wait_for_publish()`, and tuple-style iteration/indexing.
- `[client.py:ConnectFlags]`, `[client.py:DisconnectFlags]` — `NamedTuple`
  argument bundles for the VERSION2 callbacks.
- `[client.py:topic_matches_sub]` — paho's wildcard matching (`+`, `#`, `$`
  topics excluded from leading wildcards).
- `[client.py:error_string]` — human text for an `MQTTErrorCode`.
- `[client.py:_reset]` — forget every client (called by `simlab.runner`).
- `[client.py:_route]` — the bridge sink for `mqtt` / `mqtt_gone` events.
- `[client.py:MQTTv31]`, `[client.py:MQTTv311]`, `[client.py:MQTTv5]`,
  `[client.py:MQTT_ERR_SUCCESS]`, `[client.py:MQTT_ERR_NO_CONN]`,
  `[client.py:MQTT_ERR_INVAL]`, `[client.py:MQTT_CLEAN_START_FIRST_ONLY]`,
  `[client.py:QUEUE_LIMIT]` — module-level constants re-exported by `__all__`.
- `[enums.py:CallbackAPIVersion]` — `VERSION1` / `VERSION2`.
- `[enums.py:MQTTErrorCode]` — `IntEnum` of paho error codes
  (`MQTT_ERR_SUCCESS` = 0 … `MQTT_ERR_KEEPALIVE` = 16).
- `[enums.py:MQTTProtocolVersion]` — `MQTTv31` = 3, `MQTTv311` = 4, `MQTTv5` = 5.
- `[properties.py:PacketTypes]` — packet type numbers 1–15 plus `WILLMESSAGE` = 99.
- `[properties.py:Properties]` — always empty: `isEmpty()` returns `True`,
  `json()` returns `{}`, `__repr__` returns `'[]'`.
- `[reasoncodes.py:ReasonCode]` — compares equal to an `int`, a `str` name or
  another `ReasonCode`; `is_failure` is `value >= 0x80`; `json()` returns the name.
- `[__init__.py:MQTTException]` — the package's exception type;
  `__version__ = '2.1.0'`.

## Invariants
- `[client.py:Client.__init__]` rejects a `callback_api_version` that is not a
  `CallbackAPIVersion` and a `transport` outside `('tcp', 'websockets', 'unix')`.
- `[client.py:Client.connect]` raises `ValueError` for an empty host, a
  non-positive port, or a negative keepalive.
- `[client.py:Client.publish]` raises `ValueError` for an empty topic, a topic
  containing `+` or `#`, or a QoS outside `(0, 1, 2)`; `_payload_bytes` raises
  `TypeError` for unsupported payload types.
- `[client.py:_valid_filter]` accepts only well-formed filters: `#` must be the
  last level and stand alone, `+` must occupy a whole level, no `\0`.
- `[client.py:Client._next_mid]` wraps the message id at 65535 and never returns 0.
- `[client.py:Client.loop_start]` returns `MQTT_ERR_INVAL` if already started;
  `[client.py:Client.loop_stop]` returns `MQTT_ERR_INVAL` if not started.
- `[client.py:Client.disconnect]` returns `MQTT_ERR_NO_CONN` when not connected
  and clears the inbox, so nothing unread survives `disconnect()`.
- `[client.py:Client._dispatch]` drains `_acks` in FIFO order before draining
  `_inbox`; topic-specific callbacks take precedence over `on_message`.
- `[client.py:Client._receive]` keeps at most `QUEUE_LIMIT` (1000) unread
  messages per client, dropping the oldest.
- `[client.py:Client._gone]` queues the disconnect callback rather than firing it
  inline, because it runs while the bridge reads its inbox.
- `[client.py:_pump]` waits at most `timeout` seconds for the first new event and
  slices its idle wait into 0.05 s steps.
- `[client.py:Client._fire_connect]` / `_fire_subscribe` / `_fire_unsubscribe` /
  `_fire_publish` / `_fire_disconnect` shape their arguments by
  `CallbackAPIVersion` and by `MQTTv5` vs 3.1.1.
- `[reasoncodes.py:ReasonCode.__init__]` maps `identifier == -1` to value 0.

## Side Effects
- `[client.py:bridge.set_sink]` claims the `mqtt` and `mqtt_gone` event kinds at
  import time, so rclpy never sees them.
- `[client.py:Client.reconnect]` sends `{'op': 'mqtt_connect'}` and registers the
  client in the module-level `_clients` map.
- `[client.py:Client.subscribe]` / `unsubscribe` / `publish` /
  `_send_disconnect` send `mqtt_sub`, `mqtt_unsub`, `mqtt_pub` and
  `mqtt_disconnect` operations to the page.
- `[client.py:_note]` sends a `note` operation to the terminal, once per run.
- `[client.py:Client.loop_start]` / `loop_stop` add and remove a background
  callable on `simlab.bridge`.
- `[client.py:Client._receive]` calls `bridge.count_dropped(1)` when it evicts a
  message.
- `[client.py:MQTTMessageInfo.wait_for_publish]` calls `bridge.run_background()`
  and raises `RuntimeError` when `rc > 0`.
- `[client.py:Client.username_pw_set]` and `tls_set` emit a `note` explaining the
  setting is ignored; `will_set` is a no-op because the broker never loses a client.

## Verification
- Run: `npm test`
