/** Tab completion for the ros2 terminal: commands, flags, ROS names and interface types. */
import type { Graph } from '../graph';
import { isHidden } from '../names';
import { COMMANDS } from './parse';

export interface CompletionSources {
  nodes: string[];
  /** name -> type */
  topics: Record<string, string>;
  services: Record<string, string>;
  actions: Record<string, string>;
  types: { msg: string[]; srv: string[]; action: string[] };
}
export interface Completion { line: string; options: string[] }

const ACTION_SUFFIX = '/_action/send_goal';

function commonPrefix(words: string[]): string {
  let prefix = words[0] ?? '';
  for (const w of words) while (!w.startsWith(prefix)) prefix = prefix.slice(0, -1);
  return prefix;
}

export function complete(line: string, src: CompletionSources): Completion {
  const tokens = line.trim() === '' ? [] : line.trim().split(/\s+/);
  const partial = line === '' || /\s$/.test(line) ? '' : (tokens.pop() ?? '');
  const head = line.slice(0, line.length - partial.length);
  const matches = [...new Set(candidates(tokens, partial, src))].filter((c) => c.startsWith(partial)).sort();
  if (matches.length === 0) return { line, options: [] };
  if (matches.length === 1) return { line: `${head}${matches[0]} `, options: [] };
  const prefix = commonPrefix(matches);
  return { line: `${head}${prefix.length > partial.length ? prefix : partial}`, options: matches };
}

function candidates(done: string[], partial: string, src: CompletionSources): string[] {
  if (done.length === 0) return ['ros2'];
  if (done[0] !== 'ros2') return [];
  if (done.length === 1) return Object.keys(COMMANDS);
  const verbs = COMMANDS[done[1]];
  if (!verbs) return [];
  if (done.length === 2) return Object.keys(verbs);
  const spec = verbs[done[2]];
  if (!spec) return [];
  if (partial.startsWith('-')) return Object.keys(spec.flags ?? {});
  const positional: string[] = [];
  const rest = done.slice(3);
  for (let i = 0; i < rest.length; i += 1) {
    const flag = spec.flags?.[rest[i]];
    if (flag) {
      if (flag.value) i += 1;
      continue;
    }
    positional.push(rest[i]);
  }
  const index = positional.length;
  const ownType = (table: Record<string, string>, all: string[]) => {
    const t = table[positional[0]];
    return t ? [t] : all;
  };
  switch (`${done[1]} ${done[2]}`) {
    case 'node info':
    case 'param list':
    case 'param get':
    case 'param set':
      return index === 0 ? src.nodes : [];
    case 'topic echo':
    case 'topic hz':
    case 'topic info':
    case 'topic type':
      return index === 0 ? Object.keys(src.topics) : [];
    case 'topic pub':
      if (index === 0) return Object.keys(src.topics);
      return index === 1 ? ownType(src.topics, src.types.msg) : [];
    case 'service type':
      return index === 0 ? Object.keys(src.services) : [];
    case 'service call':
      if (index === 0) return Object.keys(src.services);
      return index === 1 ? ownType(src.services, src.types.srv) : [];
    case 'action info':
      return index === 0 ? Object.keys(src.actions) : [];
    case 'action send_goal':
      if (index === 0) return Object.keys(src.actions);
      return index === 1 ? ownType(src.actions, src.types.action) : [];
    case 'interface show':
      return index === 0 ? [...src.types.msg, ...src.types.srv, ...src.types.action] : [];
    case 'interface package':
      return index === 0 ? [...new Set([...src.types.msg, ...src.types.srv, ...src.types.action].map((t) => t.split('/')[0]))].sort() : [];
    default:
      return [];
  }
}

export function completionSources(graph: Graph): CompletionSources {
  const actions: Record<string, string> = {};
  for (const s of graph.services()) {
    if (s.name.endsWith(ACTION_SUFFIX)) actions[s.name.slice(0, -ACTION_SUFFIX.length)] = s.types[0].replace(/_SendGoal$/, '');
  }
  return {
    nodes: graph.nodes().filter((n) => !n.name.startsWith('_')).map((n) => n.fqn).sort(),
    topics: Object.fromEntries(graph.topics().filter((t) => !isHidden(t.name)).map((t) => [t.name, t.types[0]])),
    services: Object.fromEntries(graph.services().filter((s) => !isHidden(s.name)).map((s) => [s.name, s.types[0]])),
    actions,
    types: { msg: graph.interfaces.types('msg'), srv: graph.interfaces.types('srv'), action: graph.interfaces.types('action') },
  };
}
