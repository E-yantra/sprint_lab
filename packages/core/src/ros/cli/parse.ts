/** `ros2 …` command lines: shell-like tokenising and checking against the commands the browser supports. */

export class CliError extends Error {
  override name = 'CliError';
}

export interface Parsed { group: string; verb: string; args: string[]; flags: Record<string, string | true | string[]> }
/** A flag; `value` takes the next token, `many` collects every use of it in a list. */
interface Flag { name: string; value?: boolean; many?: boolean }
interface VerbSpec { usage: string; min: number; max: number; flags?: Record<string, Flag> }

const TYPES: Flag = { name: 'show-types' };
const ONCE: Flag = { name: 'once' };
const VERBOSE: Flag = { name: 'verbose' };
const FEEDBACK: Flag = { name: 'feedback' };
const RATE: Flag = { name: 'rate', value: true };
const FIELD: Flag = { name: 'field', value: true, many: true };
const ALL_COMMENTS: Flag = { name: 'all-comments' };
const NO_COMMENTS: Flag = { name: 'no-comments' };
const ONLY_KINDS: Record<string, Flag> = {
  '-m': { name: 'only-msgs' }, '--only-msgs': { name: 'only-msgs' },
  '-s': { name: 'only-srvs' }, '--only-srvs': { name: 'only-srvs' },
  '-a': { name: 'only-actions' }, '--only-actions': { name: 'only-actions' },
};

export const COMMANDS: Record<string, Record<string, VerbSpec>> = {
  node: {
    list: { usage: 'ros2 node list', min: 0, max: 0 },
    info: { usage: 'ros2 node info <node>', min: 1, max: 1 },
  },
  topic: {
    list: { usage: 'ros2 topic list [-t]', min: 0, max: 0, flags: { '-t': TYPES, '--show-types': TYPES } },
    echo: {
      usage: 'ros2 topic echo <topic> [--once] [--field <field>]...', min: 1, max: 1,
      flags: { '--once': ONCE, '--field': FIELD },
    },
    hz: { usage: 'ros2 topic hz <topic>', min: 1, max: 1 },
    info: { usage: 'ros2 topic info <topic> [-v]', min: 1, max: 1, flags: { '-v': VERBOSE, '--verbose': VERBOSE } },
    pub: {
      usage: 'ros2 topic pub [--once] [-r <hz>] <topic> <type> [<yaml>]', min: 2, max: 3,
      flags: { '--once': ONCE, '-1': ONCE, '-r': RATE, '--rate': RATE },
    },
    type: { usage: 'ros2 topic type <topic>', min: 1, max: 1 },
  },
  service: {
    list: { usage: 'ros2 service list [-t]', min: 0, max: 0, flags: { '-t': TYPES, '--show-types': TYPES } },
    type: { usage: 'ros2 service type <service>', min: 1, max: 1 },
    call: { usage: 'ros2 service call <service> <type> [<yaml>]', min: 2, max: 3 },
  },
  action: {
    list: { usage: 'ros2 action list [-t]', min: 0, max: 0, flags: { '-t': TYPES, '--show-types': TYPES } },
    info: { usage: 'ros2 action info <action>', min: 1, max: 1 },
    send_goal: {
      usage: 'ros2 action send_goal <action> <type> <yaml> [--feedback]', min: 3, max: 3,
      flags: { '-f': FEEDBACK, '--feedback': FEEDBACK },
    },
  },
  param: {
    list: { usage: 'ros2 param list [<node>]', min: 0, max: 1 },
    get: { usage: 'ros2 param get <node> <name>', min: 2, max: 2 },
    set: { usage: 'ros2 param set <node> <name> <value>', min: 3, max: 3 },
    dump: { usage: 'ros2 param dump <node>', min: 1, max: 1 },
    load: {
      usage: 'ros2 param load [--no-use-wildcard] <node> <parameter_file>', min: 2, max: 2,
      flags: { '--no-use-wildcard': { name: 'no-use-wildcard' } },
    },
  },
  interface: {
    show: {
      usage: 'ros2 interface show [--all-comments | --no-comments] <type>', min: 1, max: 1,
      flags: { '--all-comments': ALL_COMMENTS, '--no-comments': NO_COMMENTS },
    },
    list: { usage: 'ros2 interface list [-m] [-s] [-a]', min: 0, max: 0, flags: ONLY_KINDS },
    packages: { usage: 'ros2 interface packages [-m | -s | -a]', min: 0, max: 0, flags: ONLY_KINDS },
    package: { usage: 'ros2 interface package [-m] [-s] [-a] <package>', min: 1, max: 1, flags: ONLY_KINDS },
  },
};

export const HELP = [
  'ros2 commands available in the browser:',
  ...Object.values(COMMANDS).flatMap((verbs) => Object.values(verbs).map((v) => `  ${v.usage}`)),
  '',
  'Ctrl-C stops echo, hz, pub and send_goal.',
].join('\n');

export function tokenize(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let inToken = false;
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < line.length) current += line[++i];
      else current += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      inToken = true;
    } else if (/\s/.test(c)) {
      if (inToken) out.push(current);
      current = '';
      inToken = false;
    } else {
      current += c;
      inToken = true;
    }
  }
  if (quote) throw new CliError(`unterminated quote: ${quote}`);
  if (inToken) out.push(current);
  return out;
}

export function parseCommand(line: string): Parsed | 'help' | null {
  const tokens = tokenize(line.trim());
  if (tokens.length === 0) return null;
  if (tokens[0] !== 'ros2') throw new CliError(`${tokens[0]}: command not found. Only ros2 commands work here (type ros2 for the list).`);
  if (tokens.length === 1 || ['-h', '--help', 'help'].includes(tokens[1])) return 'help';
  const [, group, verb, ...rest] = tokens;
  const spec = COMMANDS[group]?.[verb ?? ''];
  if (!spec) throw new CliError(`ros2 ${[group, verb].filter(Boolean).join(' ')} is not available in the browser.\n${HELP}`);
  const flags: Parsed['flags'] = {};
  const args: string[] = [];
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    const flag = spec.flags?.[token];
    if (flag) {
      if (flag.value) {
        const value = rest[i + 1];
        if (value === undefined) throw new CliError(`${token} needs a value\nusage: ${spec.usage}`);
        if (flag.many) flags[flag.name] = [...((flags[flag.name] as string[] | undefined) ?? []), value];
        else flags[flag.name] = value;
        i += 1;
      } else flags[flag.name] = true;
      continue;
    }
    if (token.length > 1 && token.startsWith('-') && !/^-[\d.]/.test(token)) {
      throw new CliError(`unrecognized argument: ${token}\nusage: ${spec.usage}`);
    }
    args.push(token);
  }
  if (args.length < spec.min || args.length > spec.max) throw new CliError(`usage: ${spec.usage}`);
  return { group, verb, args, flags };
}
