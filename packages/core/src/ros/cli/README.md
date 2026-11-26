# ROS 2 CLI

## Overview

An in-page `ros2` command line that runs against the simulator's own ROS graph (`src/ros/graph.ts`)
instead of a real DDS network. It exists so students can practise the same commands they would type on a
robot: `ros2 node list`, `ros2 topic echo`, `ros2 param get`, `ros2 action send_goal`, and so on.

The package is split into four concerns:

| File | Role |
| --- | --- |
| `parse.ts` | Tokenizer, command table, help text, and flag parsing |
| `complete.ts` | Tab completion over the live graph |
| `commands.ts` | One handler per subcommand, plus parameter value parsing |
| `index.ts` | `Cli` facade that ties parsing, completion and execution together |

## Interface

### Parsing (`parse.ts`)

- `CliError` — thrown for unknown commands, bad flags and missing arguments.
- `Parsed` — the parsed command: `command`, `args`, `flags`, `positional`.
- `COMMANDS` — the command table (name, aliases, flags, handler key).
- `HELP` — the `ros2` help text shown by `ros2 --help` and the terminal's help command.
- `tokenize(line)` — splits a line into tokens, honouring quotes.
- `parseCommand(line)` — returns a `Parsed` or throws `CliError`.

### Completion (`complete.ts`)

- `CompletionSources` — node names, topic names, service names, action names, parameter names, interface types.
- `Completion` — `{ line, options }`.
- `complete(line, src)` — completes the token under the cursor.
- `completionSources(graph)` — builds `CompletionSources` from a live `Graph`.

### Commands (`commands.ts`)

- `CliIO` — `out(line)` / `err(line)` sinks.
- `CliEnv` — the graph, the interface registry, the file reader and the node the CLI runs as.
- `parseParamValue(text)` — parses a YAML-ish scalar into a `Message` value.
- `runParsed(env, p, io, signal)` — dispatches to the handler and returns an exit code.
- Handlers cover `node`, `topic`, `service`, `action`, `param`, `interface`, `run`, `launch`, `pkg`, `bag`.

### Facade (`index.ts`)

- `Cli` — `run(line, io, signal)` and `complete(line)`.
- `createCli(graph, opts)` — builds a `Cli` and registers the hidden `_ros2cli` node.
- `sleep(ms, signal)` — abortable delay used by `topic echo`/`hz` and `topic pub` loops.

## Invariants

- `[parse.ts:parseCommand]` throws `CliError` rather than returning a partial result; callers must catch it.
- `[parse.ts:tokenize]` treats a token matching `-[\d.]` as a positional argument, so negative numbers are not
  mistaken for flags.
- `[parse.ts:COMMANDS]` flags declared with `many` collect into arrays; single-valued flags keep the last value.
- `[index.ts:createCli]` registers the CLI's own node as `_ros2cli` under the root namespace, and `[names.ts:isHidden]`
  keeps it out of `ros2 node list`.
- `[commands.ts:runParsed]` returns `0` on success and a non-zero code on failure; it never throws for a user error.
- `[complete.ts:complete]` always returns the (possibly unchanged) line plus the candidate list, never `undefined`.
- `[index.ts:sleep]` rejects with the signal's abort reason when the signal fires.

## Side Effects

- `[index.ts:createCli]` mutates the `Graph` by adding a node; the node stays for the page's lifetime.
- `[commands.ts:runParsed]` can publish messages, call services, send action goals, set parameters and reset the
  simulation — all through the shared `Graph`, so other subscribers observe them.
- `[commands.ts:runParsed]` reads exercise files through `CliEnv.readFile` (used by `ros2 param load` and
  `ros2 interface show`).
- `[index.ts:Cli.run]` writes to the caller's `CliIO` sinks; it performs no direct DOM work.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
