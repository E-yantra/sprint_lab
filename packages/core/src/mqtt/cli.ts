/**
 * mosquitto_sub and mosquitto_pub in the browser's terminal, against the
 * page's MQTT broker, in mosquitto-clients syntax. -h, -p, -i, -u and -P are
 * accepted and ignored (there is one broker, in the page).
 */
import type { Completion } from '../ros/cli/complete';
import { CliError, tokenize } from '../ros/cli/parse';
import type { TerminalIO } from '../ui/terminal';
import type { MqttBroker, QoS } from './broker';

export const MQTT_HELP = [
  'MQTT commands (the browser\'s broker; -h and -p are accepted and ignored):',
  '  mosquitto_sub -t <topic> [-t <topic> ...] [-v] [-C <count>] [-R] [-N]',
  '  mosquitto_pub -t <topic> (-m <message> | -n | -f <file>) [-r] [-q <qos>]',
].join('\n');
const SUB_USAGE = MQTT_HELP.split('\n')[1].trim();
const PUB_USAGE = MQTT_HELP.split('\n')[2].trim();
const IGNORED = new Set(['-h', '-p', '-i', '-u', '-P', '--host', '--port', '--id', '--username', '--pw']);
const SUB_FLAGS = ['-t', '-v', '-C', '-R', '-N', '-q', '-h', '-p', '-i'];
const PUB_FLAGS = ['-t', '-m', '-n', '-f', '-r', '-q', '-h', '-p', '-i'];

export interface MqttCli {
  run(line: string, io: TerminalIO, signal: AbortSignal): Promise<number>;
  complete(line: string): Completion;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
function show(payload: Uint8Array): string {
  try {
    return utf8.decode(payload);
  } catch {
    return [...payload].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
}

function fail(message: string, usage?: string): never {
  throw new CliError(usage ? `${message}\n${usage}` : message);
}

interface SubArgs { topics: string[]; verbose: boolean; count: number | null; skipRetained: boolean; qos: QoS }
interface PubArgs { topic: string | null; message: string | null; empty: boolean; file: string | null; retain: boolean; qos: QoS }

function qosOf(value: string | undefined): QoS {
  if (value !== '0' && value !== '1' && value !== '2') fail('Error: -q needs 0, 1 or 2.');
  return Number(value) as QoS;
}

function parseSub(args: string[]): SubArgs {
  const out: SubArgs = { topics: [], verbose: false, count: null, skipRetained: false, qos: 0 };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (IGNORED.has(a)) i += 1;
    else if (a === '-t') {
      if (args[i + 1] === undefined) fail('Error: -t needs a topic.', SUB_USAGE);
      out.topics.push(args[(i += 1)]);
    } else if (a === '-v') out.verbose = true;
    else if (a === '-R') out.skipRetained = true;
    else if (a === '-N') { /* each payload prints on its own terminal line anyway */ }
    else if (a === '-C') {
      const n = Number(args[(i += 1)]);
      if (!Number.isInteger(n) || n < 1) fail('Error: -C needs a number of messages.');
      out.count = n;
    } else if (a === '-q') out.qos = qosOf(args[(i += 1)]);
    else fail(`Error: Unknown option '${a}'.`, SUB_USAGE);
  }
  if (out.topics.length === 0) fail('Error: You must specify a topic to subscribe to.', SUB_USAGE);
  return out;
}

function parsePub(args: string[]): PubArgs {
  const out: PubArgs = { topic: null, message: null, empty: false, file: null, retain: false, qos: 0 };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (IGNORED.has(a)) i += 1;
    else if (a === '-t') out.topic = args[(i += 1)] ?? fail('Error: -t needs a topic.', PUB_USAGE);
    else if (a === '-m') out.message = args[(i += 1)] ?? fail('Error: -m needs a message.', PUB_USAGE);
    else if (a === '-f') out.file = args[(i += 1)] ?? fail('Error: -f needs a file.', PUB_USAGE);
    else if (a === '-n') out.empty = true;
    else if (a === '-r') out.retain = true;
    else if (a === '-q') out.qos = qosOf(args[(i += 1)]);
    else fail(`Error: Unknown option '${a}'.`, PUB_USAGE);
  }
  if (out.topic === null || (out.message === null && !out.empty && out.file === null)) {
    fail('Error: Both topic and message must be supplied.', PUB_USAGE);
  }
  return out;
}

export function createMqttCli(broker: MqttBroker, readFile: (path: string) => string | undefined = () => undefined): MqttCli {
  let n = 0;

  const sub = (a: SubArgs, io: TerminalIO, signal: AbortSignal) => new Promise<number>((resolve) => {
    const client = broker.connect(`mosquitto_sub-${(n += 1)}`);
    let seen = 0;
    let done = false;
    const finish = (code: number) => {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', onAbort);
      client.disconnect();
      resolve(code);
    };
    const onAbort = () => finish(0);
    client.onDisconnect((reason) => {
      io.err(`Connection lost: ${reason}`);
      finish(1);
    });
    client.onMessage((m) => {
      if (done || (a.skipRetained && m.retain)) return;
      const text = show(m.payload);
      io.out(a.verbose ? `${m.topic} ${text}` : text);
      seen += 1;
      if (a.count !== null && seen >= a.count) finish(0);
    });
    if (signal.aborted) {
      finish(0);
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      for (const t of a.topics) {
        if (done) break; // -C reached on retained messages already
        client.subscribe(t, a.qos);
      }
    } catch (err) {
      io.err(`Error: ${(err as Error).message}`);
      finish(1);
    }
  });

  const pub = (a: PubArgs) => {
    let payload = a.message ?? '';
    if (a.file !== null) {
      const text = readFile(a.file);
      if (text === undefined) fail(`Error: can't read ${a.file}: it is not a file of this exercise.`);
      payload = text;
    }
    if (a.empty) payload = '';
    const client = broker.connect(`mosquitto_pub-${(n += 1)}`);
    try {
      client.publish(a.topic!, payload, { qos: a.qos, retain: a.retain });
    } catch (err) {
      fail(`Error: ${(err as Error).message}`);
    } finally {
      client.disconnect();
    }
    return 0;
  };

  return {
    async run(line, io, signal) {
      try {
        const [command, ...args] = tokenize(line.trim());
        if (command === 'mosquitto_sub') return await sub(parseSub(args), io, signal);
        if (command === 'mosquitto_pub') return pub(parsePub(args));
        fail(`${command}: command not found.`);
      } catch (err) {
        for (const l of (err as Error).message.split('\n')) io.err(l);
        return 1;
      }
    },
    complete(line) {
      const tokens = line.trim() === '' ? [] : line.trim().split(/\s+/);
      const partial = line === '' || /\s$/.test(line) ? '' : (tokens.pop() ?? '');
      const head = line.slice(0, line.length - partial.length);
      const previous = tokens.at(-1);
      let pool: string[] = [];
      if (previous === '-t') pool = broker.topics();
      else if (partial.startsWith('-')) pool = tokens[0] === 'mosquitto_pub' ? PUB_FLAGS : SUB_FLAGS;
      const matches = pool.filter((c) => c.startsWith(partial)).sort();
      if (matches.length === 0) return { line, options: [] };
      if (matches.length === 1) return { line: `${head}${matches[0]} `, options: [] };
      let prefix = matches[0];
      for (const m of matches) while (!m.startsWith(prefix)) prefix = prefix.slice(0, -1);
      return { line: `${head}${prefix.length > partial.length ? prefix : partial}`, options: matches };
    },
  };
}
