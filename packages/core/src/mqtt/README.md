# MQTT

## Overview

An in-page MQTT broker plus a `mosquitto_sub`/`mosquitto_pub` command line, so exercises can teach MQTT
without a network broker. Python's `paho-mqtt` talks to the same broker through the Python bridge, and the
terminal talks to it through `MqttCli`, so a program and a student can see each other's messages.

| File | Role |
| --- | --- |
| `topics.ts` | Topic and filter validation, wildcard matching |
| `broker.ts` | `MqttBroker`: clients, subscriptions, retained messages, QoS |
| `cli.ts` | `mosquitto_sub` / `mosquitto_pub` command implementations |

## Interface

### Topics (`topics.ts`)

- `topicError(topic)` — returns a message when a topic name is invalid, else `null`.
- `filterError(filter)` — same for a subscription filter.
- `topicMatches(filter, topic)` — `+`/`#` wildcard matching.

### Broker (`broker.ts`)

- `QoS`, `BrokerMessage`, `PublishOptions`, `MqttError`.
- `BrokerClient` — `id`, `subscribe`, `unsubscribe`, `publish`, `disconnect`.
- `MqttBroker` — `connect`, `topics`, `onChange`, `stats`, `reset`.

### CLI (`cli.ts`)

- `MQTT_HELP` — the help text shown in the terminal.
- `MqttCli` — `run(line, io, signal)` and `complete(line)`.
- `createMqttCli(broker, readFile)` — builds the CLI over a broker.

## Invariants

- `[topics.ts:topicMatches]` never matches a `$`-prefixed topic with a filter that starts with `+` or `#`,
  matching the MQTT spec.
- `[topics.ts:MAX_BYTES]` bounds topic length; longer topics are rejected by `topicError`.
- `[broker.ts:MqttBroker.connect]` takes over an existing client with the same id: the older client is
  disconnected, so a reconnecting program does not accumulate sessions.
- `[broker.ts:MqttBroker]` delivers messages to each subscriber in publish order.
- `[broker.ts:MqttBroker]` stores retained messages per topic and replays them to new subscribers.
- `[broker.ts:SEEN_LIMIT]` bounds the retained-message bookkeeping so a long session cannot grow without limit.
- `[cli.ts:MqttCli.run]` returns an exit code and never throws for a user error.

## Side Effects

- `[broker.ts:MqttBroker.reset]` drops every client, subscription and retained message; `src/main.ts` calls it
  when the exercise changes.
- `[broker.ts:MqttBroker.onChange]` notifies listeners on every subscription or retained-message change.
- `[cli.ts:MqttCli.run]` subscribes/publishes on the shared broker, so Python and the terminal observe each
  other's traffic.
- `[cli.ts:createMqttCli]` reads files through the supplied `readFile` for `mosquitto_pub -f`.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
