# physical-ai-sim-lab — MQTT in the browser (part A of the PacBot theme)

Date: 2026-10-17 (reworked the same day after the PacBot source review)
Status: draft, awaiting review
Builds on:
- the [Part 2 spec](2026-10-14-part2-python-ros2-design.md);
- [Plan 2d](../plans/2026-10-17-part2d-python-rclpy.md), the Python worker this extends.

## Purpose

The goal is to serve the eYRC 2026-27 **PacBot** theme from a browser with the same experience as the desktop launchers. Students then need no Ubuntu, MuJoCo, mosquitto or paho install, so far more of them can take part. The browser is a **learning environment**: official grading stays on the theme's servers, and nothing here produces graded results.

The theme is built on MQTT. A simulator (the `task_*_launch` programs) and the student's Python (the official `task_*_boilerplate.py`) talk through a mosquitto broker on `localhost:1883` using paho-mqtt 2.x.

This spec is **part A** of four:

| Part | Scope | Spec |
|---|---|---|
| **A** | MQTT in the browser: broker, paho-mqtt for in-browser Python, terminal tools | this document |
| B | PacBot tasks 1B, 2A, 2B: official robot, worlds and rules ported from the theme's simulator sources, each with its exercise | later |
| C | PacBot task 1A: the 2D grid game | later |
| D | Exercise content (folded into B and C, one exercise per task) | with B and C |

Part A is theme-agnostic. Parts B and C use it through the page-side API below.

## Success criteria

1. Every official PacBot boilerplate (`task_1a`, `task_1b`, `task_2a`, `task_2b`) runs **unchanged** in the browser's Python. They connect to `localhost:1883` and use the paho-mqtt 2.x calls they already use:
   - `mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)`, with the `mqtt.Client()` fallback;
   - `connect`, `subscribe` with a single topic or a list;
   - `publish` with JSON or plain-text payloads;
   - `loop_forever()`, and `loop_start()` followed by a `time.sleep` loop.
2. Retained messages behave as on mosquitto. A late subscriber gets the last retained value, and an empty retained message clears it. The 1A and 2A boilerplates depend on this.
3. A page-side component (a task runtime in part B) can publish and subscribe on the same broker as the student's code, at up to 500 messages per second.
4. Python never falls behind without limit. If it can't keep up, the oldest unread messages are dropped, and the terminal says how many once per run.
5. `mosquitto_sub` and `mosquitto_pub` in the terminal show and inject the same traffic, with the flags the theme's docs use.
6. Stop ends any of these programs within 1.5 s (Plan 2d's guarantee holds).

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Where student code runs | In-browser Python (the Plan 2d Pyodide worker) | No install; the same file runs against the real broker. Chosen by the user. |
| Order | Plan 2d first, then this (Plan 2e), then parts B and C | One Python runtime. Chosen by the user. |
| Broker | A small MQTT broker in the page (TypeScript), beside the ROS graph | No server; page components, Python and the terminal share one broker. Chosen by the user. |
| Python library | Our own `paho.mqtt.client` with paho-mqtt **2.1**'s API | The real package needs TCP sockets, which the browser lacks. The theme's README requires pip's paho 2.x. |
| `loop_start()` | Supported **cooperatively**: while the program sleeps (`time.sleep`) or waits in another paho call, the client's callbacks run, as paho's network thread would run them | The 1A boilerplate is `loop_start()` followed by a `time.sleep(0.2)` loop. The browser's Python has no threads. |
| Delivery | Reliable and in order for every QoS; the QoS is recorded and reported. Retained messages, client IDs and clean sessions behave as on mosquitto. | A single in-memory broker cannot lose messages; mosquitto behaviour is what the boilerplates expect |
| Timing | Free-running: nobody waits for anybody | The theme's simulators do not lock-step (verified in their sources). |

## Architecture

```
Main page thread                                     Python worker (Plan 2d)
──────────────────────────────────────────            ───────────────────────────────
mqtt/broker.ts   clients, subscriptions,        ◄── bridge ops: mqtt_connect,        paho/mqtt/client.py
                 retained store, queues              mqtt_disconnect, mqtt_sub,        (+ enums, properties,
mqtt/cli.ts      mosquitto_sub / _pub               mqtt_unsub, mqtt_pub              reasoncodes)
task runtimes    (parts B, C) use the broker's ── inbox event {t:'mqtt'} ──►        simlab: time.sleep hook
                 page-side client API
```

### Broker (`src/mqtt/broker.ts`)

`MqttBroker` knows nothing about the sim or Python.

- **Clients.**
  - `connect(clientId, opts) -> BrokerClient`. An empty `clientId` gets a generated one.
  - If a client connects with an id that is already connected, **the older client is disconnected**, as mosquitto does. Its owner gets a disconnect callback.
  - `opts.queueLimit` defaults to unlimited for page clients. The Python client uses 1000.
- **`BrokerClient`** has `subscribe(filter, qos?)`, `unsubscribe(filter)`, `publish(topic, payload, { qos?, retain? })`, `onMessage(cb)`, `onDisconnect(cb)` and `disconnect()`.
- **Topics.** Topic names and filters are checked as MQTT 3.1.1 defines them:
  - `+` and `#` wildcards in filters only;
  - `$`-topics are not matched by wildcards at the first level;
  - no NUL characters;
  - at most 65535 bytes.

  A bad name throws an error naming the rule.
- **Payloads** are byte strings, held as `Uint8Array`. The page-side API also accepts and returns strings, encoded as UTF-8.
- **Retained messages.** One retained message per topic. A publish with retain and an empty payload deletes it. On subscribe, matching retained messages are delivered at once, flagged `retain=true`. Live deliveries carry `retain=false`, as in MQTT 3.1.1.
- **Delivery** is synchronous and in publish order.
  - A client whose queue is at its limit drops its oldest undelivered message and counts the drop. Python reads its queue from the inbox, so only Python's queue can fill.
  - `stats()` reports, per client, the number delivered and dropped.
- **`topics()`** lists the topics seen recently, plus the retained topics (for completion and debugging). `onChange` notifies listeners when that list changes.
- **Reset.** `reset()` clears the retained store and disconnects every client. A task runtime calls it when its exercise unloads or is reset.

### Python side (`python/paho/mqtt/`, in `simlab.zip`)

The module follows paho-mqtt 2.1.

- **`Client(callback_api_version=CallbackAPIVersion.VERSION1, client_id="", clean_session=None, userdata=None, protocol=MQTTv311, transport="tcp", reconnect_on_failure=True, manual_ack=False)`**.
  - `CallbackAPIVersion.VERSION1` and `VERSION2` give the two callback signature families exactly as paho calls them. Reason codes are `ReasonCode` objects in VERSION2 and ints in VERSION1.
  - Callbacks: `on_connect`, `on_connect_fail`, `on_disconnect`, `on_message`, `on_subscribe`, `on_unsubscribe`, `on_publish`, `on_log`. Also `message_callback_add` and `message_callback_remove`.
- **Connecting.**
  - `connect(host, port=1883, keepalive=60, bind_address="", bind_port=0, clean_start=..., properties=None)` accepts any address and connects to the in-page broker. It prints once: `Connected to the browser's MQTT broker (asked for <host>:<port>)`.
  - As in paho, `on_connect` runs from the network loop, not inside `connect()`. Subscriptions made before the loop runs are queued and sent.
  - Also: `connect_async`, `reconnect`, `disconnect`, `is_connected`, `user_data_set` and `will_set` (accepted, never fired).
  - Also: `username_pw_set` and `tls_set` (accepted, ignored, noted once).
- **Messaging.**
  - `subscribe(topic, qos=0)` accepts a string, a `(topic, qos)` pair, or a list of either. It returns `(MQTT_ERR_SUCCESS, mid)`. `unsubscribe` is the same.
  - `publish(topic, payload=None, qos=0, retain=False, properties=None)`:
    - `payload` may be str (UTF-8), bytes, bytearray, int, float or None, as paho converts them;
    - it returns an `MQTTMessageInfo` with `rc`, `mid`, `is_published()` and `wait_for_publish(timeout)`.
  - `MQTTMessage` has `topic`, `payload` (bytes), `qos`, `retain`, `mid`, `timestamp`, `state` and `dup`.
- **Loops.**
  - `loop_forever(timeout=1.0, retry_first_connection=False)` dispatches until `disconnect()` or Stop (`KeyboardInterrupt`).
  - `loop(timeout=1.0)` dispatches what has arrived, waiting up to `timeout`.
  - `loop_start()` / `loop_stop()` mark the client as having a background loop. Its callbacks then run whenever the program is blocked in:
    - `time.sleep()` (patched by the runtime);
    - `MQTTMessageInfo.wait_for_publish()`;
    - another client's `loop`/`loop_forever`;
    - Plan 2d's bridge waits.
  - Callbacks never run in the middle of other Python code, which is safer than a real thread. Code that busy-waits without sleeping sees no messages; the exercise text says to sleep.
- **Also provided:**
  - module functions `topic_matches_sub(sub, topic)` and `error_string(rc)`;
  - constants `MQTT_ERR_SUCCESS`, `MQTT_ERR_NO_CONN`, `MQTTv31`, `MQTTv311`, `MQTTv5`, `MQTT_CLEAN_START_FIRST_ONLY`;
  - `paho.mqtt.enums` (`CallbackAPIVersion`, `MQTTErrorCode`), `paho.mqtt.reasoncodes.ReasonCode` and `paho.mqtt.properties.Properties`, with properties accepted and passed through empty.
- **Bridge (Plan 2d additions).**
  - Operations: `mqtt_connect {client_id, queue}`, `mqtt_disconnect`, `mqtt_sub {filter, qos}`, `mqtt_unsub`, `mqtt_pub {topic, payload_b64 | payload_text, qos, retain}`.
  - New inbox event: `{t: 'mqtt', client, topic, payload, qos, retain}`.
  - When the program ends, the host disconnects its clients. Retained messages they published stay until the task runtime resets the broker, as on mosquitto.
- **Sleep hook.** The runtime replaces `time.sleep` with a version that dispatches background-loop clients until the time is up. It still blocks for real (wall) time, and Stop still interrupts it.

### Terminal (`src/mqtt/cli.ts`)

MQTT commands run in the **same terminal as `ros2`**, the same way.
- **Routing.** The terminal's backend sends a line to the ROS CLI or to the MQTT CLI by its first word (`ros2` or `mosquitto_sub`/`mosquitto_pub`). Both run against the same page (ROS graph and broker), so a participant can watch `pacbot/sensors` with `mosquitto_sub` while `ros2` commands work alongside.
- **The terminal's features apply to both:** Up/Down history (shared), Tab completion (command names, flags and topics), Ctrl-C to stop a streaming command (`mosquitto_sub` like `ros2 topic echo`), and streaming output that follows the bottom.
- **Help.** A line starting with anything else prints "`<word>`: command not found" followed by both command lists, `ros2 …` and `mosquitto_sub`/`mosquitto_pub`. A bare `mosquitto_sub` or `mosquitto_pub` prints its usage. This replaces today's "Only ros2 commands work here".
- **Availability.** MQTT commands are always available, even where Python is not (e.g. plain HTTP on the LAN), because the broker runs on the page. So the Task 0 check (`mosquitto_sub -t eyrc/pacbot/test` in one terminal line, `mosquitto_pub … -m "hello pacbot"` after Ctrl-C, or in a popped-out terminal) works on any page.

Two commands, in mosquitto-clients syntax. `-h`, `-p`, `-q`, `-i`, `-u` and `-P` are accepted and ignored.
- `mosquitto_sub -t <filter> [-t …] [-v] [-C <count>] [-R] [-N]`
  - prints payloads, or `topic payload` with `-v`;
  - `-R` skips retained messages and `-N` omits the trailing newline;
  - it stops at Ctrl-C or after the count;
  - binary payloads print as hex.
- `mosquitto_pub -t <topic> (-m <message> | -n | -f <file-in-exercise>) [-r]`
  - `-n` publishes an empty message;
  - `-r` retains, so `-r -n` clears a retained topic.

Tab completion offers known topics. A bad flag prints mosquitto's usage line for that command.

## What participants see

- **Program.** The theme's boilerplate as the starter. Run, Stop, program output and read-only controls come from Plan 2d. One terminal line confirms the broker connection.
- **Terminal.** The theme's own debugging commands work. For example, `mosquitto_sub -t pacbot/sensors -C 1 -v`, and the Task 0 check `mosquitto_sub -t eyrc/pacbot/test` with `mosquitto_pub -t eyrc/pacbot/test -m "hello pacbot"`.
- **Simulators.** The PacBot simulators themselves (worlds, HUD, rules) come in parts B and C.

## Error handling

| Situation | What happens |
|---|---|
| Invalid topic or filter in Python | `ValueError` with paho's message (e.g. "Invalid subscription filter."); terminal commands print the rule |
| `publish` before `connect` | `rc = MQTT_ERR_NO_CONN`, as paho |
| Python falls behind | Oldest unread messages dropped; once per run: "Python could not keep up: N MQTT messages were dropped (the oldest unread)" |
| Two clients with the same id | The older one is disconnected (`on_disconnect`), as on mosquitto |
| Busy loop without sleeping after `loop_start()` | Callbacks wait until the program sleeps; Stop still works |
| Program ends or is stopped | Its clients are disconnected; retained messages stay until the exercise resets |
| TLS, username/password, wills | Accepted and ignored; one note in the terminal |

## Testing

- **Broker (unit):**
  - topic and filter validation and matching (paho's `topic_matches_sub` cases);
  - order and retained rules (delivery on subscribe, clearing with an empty payload, the retain flag on live messages);
  - duplicate client ids, queue limits and drop counts, `reset()`.
- **paho module, in real Pyodide** (Plan 2d's Node harness, against a real broker):
  - VERSION1 and VERSION2 callbacks;
  - `on_connect` fired by the loop;
  - subscribing with a single topic or a list;
  - payload conversions, and `MQTTMessageInfo`;
  - `loop_forever` ended by `disconnect()` and by Stop;
  - `loop(timeout)`;
  - `loop_start()` with a `time.sleep` loop receiving messages;
  - wildcard dispatch and `message_callback_add`;
  - retained delivery, drops under load, cleanup at program end.
- **The theme's boilerplates, unchanged** (copied from `eYRC_26-27_PacBot` into test fixtures):
  - each connects, subscribes and publishes as it should against a scripted page-side client that plays the simulator's topics;
  - 1A's `loop_start()` loop answers a retained pose;
  - 1B, 2A and 2B answer each sensors message with a `wheel_vel` in the exact `{"left": …, "right": …}` format.
- **Terminal (unit):**
  - `mosquitto_sub` and `mosquitto_pub` parsing and output; the `-C`, `-v`, `-R`, `-r` and `-n` flags; Ctrl-C; completion;
  - routing by first word: `ros2` lines still reach the ROS CLI, `mosquitto_*` lines reach the MQTT CLI;
  - the shared history, and the "command not found" help listing both families.
- **Throughput:** a page client publishing 500 messages per second of JSON sensors. A trivial Python echo controller answers at least 90% of them in the Node harness, and the rest are counted as dropped.
- **Browser (Playwright):** the Task 0 check (`mosquitto_sub` in the terminal receives a `mosquitto_pub`), and a Python program's message seen by `mosquitto_sub`.

## Out of scope (for part A)

- The PacBot simulators, robot, worlds, HUD and rules: parts B and C. They replace the current stand-in `pacbot-1b-wall-following` exercise and `public/robots/pacbot` model.
- Connecting to an external broker (WebSockets/TLS) or driving the browser sim from a laptop script.
- MQTT 5 features beyond accepting their arguments; will messages; persistent sessions across page reloads.
- Real threads. `loop_start()` is cooperative, as described.
- Graded results. The browser is a learning environment; official grading stays on the theme's servers.
