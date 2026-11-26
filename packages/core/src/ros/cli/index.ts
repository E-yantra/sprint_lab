/** The ros2 terminal's engine: one hidden CLI node and run(line) for each command line typed. */
import { type Graph, type GraphNode } from '../graph';
import { runParsed, type CliIO } from './commands';
import { HELP, parseCommand } from './parse';

export type { CliIO } from './commands';

export interface Cli {
  run(line: string, io: CliIO, signal: AbortSignal): Promise<number>;
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

export function createCli(
  graph: Graph,
  opts: {
    wallNow?: () => number;
    sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
    /** Exercise files, for `ros2 param load`. */
    readFile?: (path: string) => string | undefined;
  } = {},
): Cli {
  let node: GraphNode | null = null;
  const wallNow = opts.wallNow ?? (() => performance.now() / 1000);
  const wait = opts.sleep ?? sleep;
  return {
    async run(line, io, signal) {
      let parsed;
      try {
        parsed = parseCommand(line);
      } catch (err) {
        io.err((err as Error).message);
        return 1;
      }
      if (parsed === null) return 0;
      if (parsed === 'help') {
        for (const l of HELP.split('\n')) io.out(l);
        return 0;
      }
      if (!node || !graph.hasNode(node.id)) node = graph.addNode('_ros2cli', '/', 'cli');
      return runParsed({ graph, node, wallNow, sleep: wait, readFile: opts.readFile }, parsed, io, signal);
    },
  };
}
