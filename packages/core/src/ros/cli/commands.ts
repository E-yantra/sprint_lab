/**
 * The ros2 commands the browser supports, run against the in-page graph. The
 * output follows the real ros2 CLI (Lyrical) closely, so what participants see
 * here is what they will see on a lab machine with the real arm.
 */
import { parse as parseYamlText } from 'yaml';
import { ActionClient, GoalStatus, STATUS_NAMES } from '../actions';
import { DEFAULT_QOS, type Endpoint, type Graph, type GraphNode, type QoS } from '../graph';
import { FieldPathError, pyFloat, type Kind, type Message } from '../messages';
import { isHidden } from '../names';
import { dumpParameterFile, parametersFromFile } from '../param-file';
import { decodeParam, ParamType } from '../params';
import { CliError, type Parsed } from './parse';

export interface CliIO { out(line: string): void; err(line: string): void }
export interface CliEnv {
  graph: Graph;
  node: GraphNode;
  /** Seconds, for `topic hz`. */
  wallNow(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  /** An exercise file's text, for `param load`; undefined when there is no such file. */
  readFile?(path: string): string | undefined;
}

type Handler = (env: CliEnv, p: Parsed, io: CliIO, signal: AbortSignal) => Promise<number>;

const visible = (name: string) => !isHidden(name);
const absolute = (name: string) => (name.startsWith('/') ? name : `/${name}`);
const indent = (text: string, by: string) => text.split('\n').map((l) => by + l).join('\n');
const MAX_HZ_WINDOW = 10000;

function aborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });
}

/** Resolves true when `ready()` becomes true (re-checked on every graph change), false if aborted first. */
function waitFor(graph: Graph, ready: () => boolean, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (ready()) {
      resolve(true);
      return;
    }
    const off = graph.onChange(() => {
      if (!ready()) return;
      off();
      resolve(true);
    });
    signal.addEventListener('abort', () => {
      off();
      resolve(false);
    }, { once: true });
  });
}

function yamlArgument(text: string | undefined): unknown {
  if (text === undefined || text.trim() === '') return {};
  try {
    return parseYamlText(text) ?? {};
  } catch (err) {
    throw new CliError(`Could not read the YAML argument: ${String((err as Error).message).split('\n')[0]}`);
  }
}

/** The QoS ros2cli's choose_qos picks: reliable, and transient-local, only when every publisher is. */
function matchingQos(graph: Graph, name: string): QoS {
  const pubs = graph.topics().find((t) => t.name === name)?.publishers ?? [];
  if (pubs.length === 0) return DEFAULT_QOS;
  return {
    ...DEFAULT_QOS,
    reliability: pubs.every((e) => e.qos.reliability === 'reliable') ? 'reliable' : 'best_effort',
    durability: pubs.every((e) => e.qos.durability === 'transient_local') ? 'transient_local' : 'volatile',
  };
}

function topicType(graph: Graph, name: string): string | undefined {
  return graph.topics().find((t) => t.name === name)?.types[0];
}

function actions(graph: Graph) {
  const suffix = '/_action/send_goal';
  return graph.services().filter((s) => s.name.endsWith(suffix)).map((s) => ({
    name: s.name.slice(0, -suffix.length),
    type: s.types[0].replace(/_SendGoal$/, ''),
    servers: s.servers.map((e) => e.node),
    clients: s.clients.map((e) => e.node),
  }));
}

function splitList(s: string): string[] {
  const out: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const c of s) {
    if (quote) {
      current += c;
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
      current += c;
    } else if (c === ',') {
      out.push(current.trim());
      current = '';
    } else current += c;
  }
  if (current.trim() !== '' || out.length > 0) out.push(current.trim());
  return out;
}

const unquote = (s: string) => (s.length >= 2 && (s[0] === '"' || s[0] === "'") && s.at(-1) === s[0] ? s.slice(1, -1) : s);
const INT = /^[-+]?\d+$/;
const FLOAT = /^[-+]?(\d+\.\d*|\.\d+|\d+(\.\d*)?[eE][-+]?\d+)$/;
const BOOL = /^(true|false)$/i;

/** A ParameterValue from text, typed the way `ros2 param set` types it (YAML rules). */
export function parseParamValue(text: string): Message {
  const t = text.trim();
  if (BOOL.test(t)) return { type: ParamType.BOOL, bool_value: /^true$/i.test(t) };
  if (INT.test(t)) return { type: ParamType.INTEGER, integer_value: Number(t) };
  if (FLOAT.test(t)) return { type: ParamType.DOUBLE, double_value: Number(t) };
  if (t.startsWith('[') && t.endsWith(']')) {
    const items = splitList(t.slice(1, -1));
    if (items.length > 0 && items.every((i) => BOOL.test(i))) {
      return { type: ParamType.BOOL_ARRAY, bool_array_value: items.map((i) => /^true$/i.test(i)) };
    }
    if (items.length > 0 && items.every((i) => INT.test(i))) return { type: ParamType.INTEGER_ARRAY, integer_array_value: items.map(Number) };
    if (items.length > 0 && items.every((i) => INT.test(i) || FLOAT.test(i))) {
      return { type: ParamType.DOUBLE_ARRAY, double_array_value: items.map(Number) };
    }
    return { type: ParamType.STRING_ARRAY, string_array_value: items.map(unquote) };
  }
  return { type: ParamType.STRING, string_value: unquote(t) };
}

function describeParam(pv: Message): string | null {
  const v = decodeParam(pv);
  const py = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  switch (Number(pv.type)) {
    case ParamType.BOOL: return `Boolean value is: ${v ? 'True' : 'False'}`;
    case ParamType.INTEGER: return `Integer value is: ${String(v)}`;
    case ParamType.DOUBLE: return `Double value is: ${pyFloat(v as number)}`;
    case ParamType.STRING: return `String value is: ${String(v)}`;
    case ParamType.BYTE_ARRAY: return `Byte values are: [${(v as number[]).join(', ')}]`;
    case ParamType.BOOL_ARRAY: return `Boolean values are: [${(v as boolean[]).map((b) => (b ? 'True' : 'False')).join(', ')}]`;
    case ParamType.INTEGER_ARRAY: return `Integer values are: array('q', [${(v as number[]).join(', ')}])`;
    case ParamType.DOUBLE_ARRAY: return `Double values are: array('d', [${(v as number[]).map(pyFloat).join(', ')}])`;
    case ParamType.STRING_ARRAY: return `String values are: [${(v as string[]).map(py).join(', ')}]`;
    default: return null;
  }
}

/** Call one of a node's parameter services; null when the node (or its service) does not exist. */
async function paramCall(env: CliEnv, fqn: string, service: string, type: string, request: Message): Promise<Message | null> {
  const name = `${fqn}/${service}`;
  if (!env.graph.services().some((s) => s.name === name && s.servers.length > 0)) return null;
  const client = env.graph.createClient(env.node, name, `rcl_interfaces/srv/${type}`);
  try {
    return await client.call(request);
  } finally {
    client.destroy();
  }
}

const HANDLERS: Record<string, Handler> = {
  async 'node list'({ graph }, _p, io) {
    for (const fqn of graph.nodes().filter((n) => !n.name.startsWith('_')).map((n) => n.fqn).sort()) io.out(fqn);
    return 0;
  },

  async 'node info'({ graph }, p, io) {
    const fqn = absolute(p.args[0]);
    const node = graph.nodes().find((n) => n.fqn === fqn);
    if (!node) {
      io.err(`Unable to find node '${fqn}'`);
      return 1;
    }
    const mine = (ends: Endpoint[]) => ends.some((e) => e.node.id === node.id);
    const section = (title: string, entries: string[]) => {
      io.out(`  ${title}:`);
      if (entries.length === 0) io.out('');
      for (const e of entries) io.out(`    ${e}`);
    };
    const topics = graph.topics().filter((t) => visible(t.name));
    const services = graph.services().filter((s) => visible(s.name));
    const acts = actions(graph);
    io.out(fqn);
    section('Subscribers', topics.filter((t) => mine(t.subscribers)).map((t) => `${t.name}: ${t.types.join(', ')}`));
    section('Publishers', topics.filter((t) => mine(t.publishers)).map((t) => `${t.name}: ${t.types.join(', ')}`));
    section('Service Servers', services.filter((s) => mine(s.servers)).map((s) => `${s.name}: ${s.types.join(', ')}`));
    section('Service Clients', services.filter((s) => mine(s.clients)).map((s) => `${s.name}: ${s.types.join(', ')}`));
    section('Action Servers', acts.filter((a) => a.servers.some((n) => n.id === node.id)).map((a) => `${a.name}: ${a.type}`));
    section('Action Clients', acts.filter((a) => a.clients.some((n) => n.id === node.id)).map((a) => `${a.name}: ${a.type}`));
    return 0;
  },

  async 'topic list'({ graph }, p, io) {
    for (const t of graph.topics().filter((x) => visible(x.name))) io.out(p.flags['show-types'] ? `${t.name} [${t.types.join(', ')}]` : t.name);
    return 0;
  },

  async 'topic type'({ graph }, p, io) {
    const t = graph.topics().find((x) => x.name === absolute(p.args[0]));
    if (!t) {
      io.err(`Unknown topic '${absolute(p.args[0])}'`);
      return 1;
    }
    for (const type of t.types) io.out(type);
    return 0;
  },

  async 'topic info'({ graph }, p, io) {
    const name = absolute(p.args[0]);
    const t = graph.topics().find((x) => x.name === name);
    if (!t) {
      io.err(`Unknown topic '${name}'`);
      return 1;
    }
    io.out(`Type: ${t.types.join(', ')}`);
    const block = (kind: string, ends: Endpoint[], endpointType: string) => {
      if (p.flags.verbose) io.out('');
      io.out(`${kind} count: ${ends.length}`);
      if (!p.flags.verbose) return;
      io.out('');
      for (const e of ends) {
        io.out(`Node name: ${e.node.name}`);
        io.out(`Node namespace: ${e.node.namespace}`);
        io.out(`Topic type: ${e.type}`);
        io.out(`Endpoint type: ${endpointType}`);
        io.out('QoS profile:');
        io.out(`  Reliability: ${e.qos.reliability.toUpperCase()}`);
        io.out(`  History (Depth): ${e.qos.history.toUpperCase()} (${e.qos.depth})`);
        io.out(`  Durability: ${e.qos.durability.toUpperCase()}`);
        io.out('');
      }
    };
    block('Publisher', t.publishers, 'PUBLISHER');
    block('Subscription', t.subscribers, 'SUBSCRIPTION');
    return 0;
  },

  async 'topic echo'({ graph, node }, p, io, signal) {
    const name = absolute(p.args[0]);
    const type = topicType(graph, name);
    if (!type) {
      io.err(`WARNING: topic [${name}] does not appear to be published yet`);
      io.err('Could not determine the type for the passed topic');
      return 1;
    }
    const fields = ((p.flags.field as string[] | undefined) ?? []).map((field) => {
      const steps = field.split('.').filter(Boolean);
      if (steps.length === 0) throw new CliError(`Invalid field value '${field}'`);
      return steps;
    });
    let code = 0;
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    const sub = graph.createSubscription(node, name, type, (msg) => {
      if (code !== 0) return;
      if (fields.length === 0) io.out(graph.interfaces.toYaml(type, msg));
      for (const steps of fields) {
        try {
          for (const line of graph.interfaces.fieldLines(type, msg, steps)) io.out(line);
        } catch (err) {
          if (!(err instanceof FieldPathError)) throw err;
          io.err(`Invalid field '${steps.join('.')}': ${err.message}`);
          code = 1;
          finish();
          return;
        }
      }
      io.out('---');
      if (p.flags.once) finish();
    }, matchingQos(graph, name));
    try {
      await Promise.race([done, aborted(signal)]);
    } finally {
      sub.destroy();
    }
    return code;
  },

  async 'topic hz'(env, p, io, signal) {
    const { graph, node } = env;
    const name = absolute(p.args[0]);
    const type = topicType(graph, name);
    if (!type) {
      io.err(`WARNING: topic [${name}] does not appear to be published yet`);
      return 1;
    }
    const times: number[] = [];
    let printed = 0;
    let total = 0;
    const sub = graph.createSubscription(node, name, type, () => {
      times.push(env.wallNow());
      total += 1;
      if (times.length > MAX_HZ_WINDOW) times.shift();
    }, matchingQos(graph, name));
    try {
      while (!signal.aborted) {
        await env.sleep(1000, signal);
        if (total === printed || times.length < 2) {
          if (!signal.aborted) io.out('no new messages');
          continue;
        }
        printed = total;
        const gaps = times.slice(1).map((t, i) => t - times[i]);
        const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
        const std = Math.sqrt(gaps.reduce((a, gap) => a + (gap - mean) ** 2, 0) / gaps.length);
        io.out(`average rate: ${(1 / mean).toFixed(3)}`);
        io.out(`\tmin: ${Math.min(...gaps).toFixed(3)}s max: ${Math.max(...gaps).toFixed(3)}s std dev: ${std.toFixed(5)}s window: ${times.length}`);
      }
    } finally {
      sub.destroy();
    }
    return 0;
  },

  async 'topic pub'(env, p, io, signal) {
    const { graph, node } = env;
    const [topicArg, typeArg, yamlArg] = p.args;
    const type = graph.interfaces.resolve(typeArg, 'msg');
    const msg = graph.interfaces.fill(type, yamlArgument(yamlArg));
    const rate = p.flags.rate === undefined ? 1 : Number(p.flags.rate);
    if (!(rate > 0)) throw new CliError(`-r must be a positive number, got ${String(p.flags.rate)}`);
    const pub = graph.createPublisher(node, absolute(topicArg), type);
    try {
      io.out('publisher: beginning loop');
      for (let count = 1; ; count += 1) {
        pub.publish(msg);
        io.out(`publishing #${count}: ${graph.interfaces.toPython(type, msg)}`);
        io.out('');
        if (p.flags.once || signal.aborted) break;
        await env.sleep(1000 / rate, signal);
        if (signal.aborted) break;
      }
    } finally {
      pub.destroy();
    }
    return 0;
  },

  async 'service list'({ graph }, p, io) {
    for (const s of graph.services().filter((x) => visible(x.name))) io.out(p.flags['show-types'] ? `${s.name} [${s.types.join(', ')}]` : s.name);
    return 0;
  },

  async 'service type'({ graph }, p, io) {
    const s = graph.services().find((x) => x.name === absolute(p.args[0]));
    if (!s) {
      io.err(`Unknown service '${absolute(p.args[0])}'`);
      return 1;
    }
    for (const type of s.types) io.out(type);
    return 0;
  },

  async 'service call'({ graph, node }, p, io, signal) {
    const [serviceArg, typeArg, yamlArg] = p.args;
    const type = graph.interfaces.resolve(typeArg, 'srv');
    const def = graph.interfaces.service(type);
    const request = graph.interfaces.fill(def.request, yamlArgument(yamlArg));
    const client = graph.createClient(node, absolute(serviceArg), type);
    try {
      if (!client.isReady()) {
        io.out('waiting for service to become available...');
        if (!(await waitFor(graph, () => client.isReady(), signal))) return 1;
      }
      io.out(`requester: making request: ${graph.interfaces.toPython(def.request, request)}`);
      io.out('');
      const response = await client.call(request);
      io.out('response:');
      io.out(graph.interfaces.toPython(def.response, response));
      io.out('');
      return 0;
    } finally {
      client.destroy();
    }
  },

  async 'action list'({ graph }, p, io) {
    for (const a of actions(graph)) io.out(p.flags['show-types'] ? `${a.name} [${a.type}]` : a.name);
    return 0;
  },

  async 'action info'({ graph }, p, io) {
    const name = absolute(p.args[0]);
    const a = actions(graph).find((x) => x.name === name);
    if (!a) {
      io.err(`Unknown action '${name}'`);
      return 1;
    }
    io.out(`Action: ${name}`);
    const visibleClients = a.clients.filter((n) => !n.name.startsWith('_'));
    io.out(`Action clients: ${visibleClients.length}`);
    for (const n of visibleClients) io.out(`    ${n.fqn}`);
    io.out(`Action servers: ${a.servers.length}`);
    for (const n of a.servers) io.out(`    ${n.fqn}`);
    return 0;
  },

  async 'action send_goal'({ graph, node }, p, io, signal) {
    const [actionArg, typeArg, yamlArg] = p.args;
    const type = graph.interfaces.resolve(typeArg, 'action');
    const def = graph.interfaces.action(type);
    const goalMsg = graph.interfaces.fill(def.goal, yamlArgument(yamlArg));
    const client = new ActionClient(graph, node, absolute(actionArg), type);
    try {
      io.out('Waiting for an action server to become available...');
      if (!(await waitFor(graph, () => client.isServerReady(), signal))) return 1;
      io.out('Sending goal:');
      io.out(indent(graph.interfaces.toYaml(def.goal, goalMsg), '     '));
      io.out('');
      const onFeedback = p.flags.feedback ? (fb: Message) => {
        io.out('Feedback:');
        io.out(indent(graph.interfaces.toYaml(def.feedback, fb), '    '));
        io.out('');
      } : undefined;
      const goal = await client.sendGoal(goalMsg, onFeedback);
      if (!goal.accepted) {
        io.out('Goal was rejected.');
        return 1;
      }
      io.out(`Goal accepted with ID: ${goal.id}`);
      io.out('');
      const result = goal.result();
      const cancel = () => {
        io.out('Canceling goal...');
        void goal.cancel();
      };
      if (signal.aborted) cancel();
      else signal.addEventListener('abort', cancel, { once: true });
      const { status, result: value } = await result;
      signal.removeEventListener('abort', cancel);
      io.out('Result:');
      io.out(indent(graph.interfaces.toYaml(def.result, value), '    '));
      io.out('');
      io.out(`Goal finished with status: ${STATUS_NAMES[status]}`);
      return status === GoalStatus.SUCCEEDED ? 0 : 1;
    } finally {
      client.destroy();
    }
  },

  async 'param list'(env, p, io) {
    const single = p.args[0] !== undefined;
    const targets = single ? [absolute(p.args[0])] : env.graph.nodes().filter((n) => !n.name.startsWith('_')).map((n) => n.fqn).sort();
    for (const fqn of targets) {
      const res = await paramCall(env, fqn, 'list_parameters', 'ListParameters', {});
      if (!res) {
        if (single) {
          io.err(`Node not found: ${fqn}`);
          return 1;
        }
        continue;
      }
      if (!single) io.out(`${fqn}:`);
      for (const name of [...((res.result as Message).names as string[])].sort()) io.out(`  ${name}`);
    }
    return 0;
  },

  async 'param get'(env, p, io) {
    const fqn = absolute(p.args[0]);
    const res = await paramCall(env, fqn, 'get_parameters', 'GetParameters', { names: [p.args[1]] });
    if (!res) {
      io.err(`Node not found: ${fqn}`);
      return 1;
    }
    const text = describeParam((res.values as Message[])[0]);
    io.out(text ?? 'Parameter not set.');
    return text === null ? 1 : 0;
  },

  async 'param set'(env, p, io) {
    const fqn = absolute(p.args[0]);
    const res = await paramCall(env, fqn, 'set_parameters', 'SetParameters', {
      parameters: [{ name: p.args[1], value: parseParamValue(p.args[2]) }],
    });
    if (!res) {
      io.err(`Node not found: ${fqn}`);
      return 1;
    }
    const result = (res.results as Message[])[0];
    if (result.successful) {
      io.out('Set parameter successful');
      return 0;
    }
    io.out(`Setting parameter failed: ${String(result.reason)}`);
    return 1;
  },

  async 'param dump'(env, p, io) {
    const fqn = absolute(p.args[0]);
    const list = await paramCall(env, fqn, 'list_parameters', 'ListParameters', {});
    if (!list) {
      io.err('Node not found');
      return 1;
    }
    const names = [...((list.result as Message).names as string[])].sort();
    const got = await paramCall(env, fqn, 'get_parameters', 'GetParameters', { names });
    const values = (got?.values as Message[] | undefined) ?? [];
    for (const line of dumpParameterFile(fqn, names.map((n, i) => [n, values[i]]))) io.out(line);
    return 0;
  },

  async 'param load'(env, p, io) {
    const fqn = absolute(p.args[0]);
    const path = p.args[1];
    if (!env.graph.services().some((s) => s.name === `${fqn}/set_parameters` && s.servers.length > 0)) {
      io.err('Node not found');
      return 1;
    }
    const text = env.readFile?.(path);
    if (text === undefined) {
      io.err(`[Errno 2] No such file or directory: '${path}'`);
      return 1;
    }
    const parameters = parametersFromFile(text, fqn, !p.flags['no-use-wildcard'], parseParamValue);
    const res = await paramCall(env, fqn, 'set_parameters', 'SetParameters', { parameters });
    const results = (res?.results as Message[] | undefined) ?? [];
    let failed = 0;
    parameters.forEach(({ name }, i) => {
      const result = results[i];
      const reason = result?.reason ? `: ${String(result.reason)}` : '';
      if (result?.successful) io.out(`Set parameter ${name} successful${reason}`);
      else {
        io.err(`Set parameter ${name} failed${reason}`);
        failed += 1;
      }
    });
    return failed ? 1 : 0;
  },

  async 'interface show'({ graph }, p, io) {
    if (p.flags['all-comments'] && p.flags['no-comments']) {
      throw new CliError('argument --no-comments: not allowed with argument --all-comments');
    }
    for (const line of graph.interfaces.showLines(p.args[0], !p.flags['no-comments'], Boolean(p.flags['all-comments']))) io.out(line);
    return 0;
  },

  async 'interface list'({ graph }, p, io) {
    for (const [kind, title] of [['msg', 'Messages:'], ['srv', 'Services:'], ['action', 'Actions:']] as const) {
      if (!onlyKinds(p).includes(kind)) continue;
      io.out(title);
      for (const pkg of graph.interfaces.packages([kind])) {
        for (const type of graph.interfaces.packageTypes(pkg, [kind])) io.out(`    ${type}`);
      }
    }
    return 0;
  },

  async 'interface packages'({ graph }, p, io) {
    // As ros2cli: one kind at most, messages over services over actions.
    const kind = p.flags['only-msgs'] ? 'msg' : p.flags['only-srvs'] ? 'srv' : p.flags['only-actions'] ? 'action' : null;
    for (const pkg of graph.interfaces.packages(kind ? [kind] : undefined)) io.out(pkg);
    return 0;
  },

  async 'interface package'({ graph }, p, io) {
    for (const type of graph.interfaces.packageTypes(p.args[0], onlyKinds(p))) io.out(type);
    return 0;
  },
};

/** The kinds -m, -s and -a ask for; all three when none is given. */
function onlyKinds(p: Parsed): Kind[] {
  const asked = (['msg', 'srv', 'action'] as const).filter((k, i) => p.flags[['only-msgs', 'only-srvs', 'only-actions'][i]]);
  return asked.length ? [...asked] : ['msg', 'srv', 'action'];
}

export async function runParsed(env: CliEnv, p: Parsed, io: CliIO, signal: AbortSignal): Promise<number> {
  try {
    return await HANDLERS[`${p.group} ${p.verb}`](env, p, io, signal);
  } catch (err) {
    io.err(err instanceof Error ? err.message : String(err));
    return 1;
  }
}
