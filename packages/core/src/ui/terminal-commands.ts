/**
 * The terminal's commands: each line goes to the command set its first word
 * belongs to (ros2, or mosquitto_sub/mosquitto_pub), so ROS and MQTT tools
 * share one terminal, its history and its Tab completion.
 */
import type { Completion } from '../ros/cli/complete';
import type { TerminalBackend, TerminalIO } from './terminal';

export interface CommandSet {
  words: string[];
  /** Lines listed when a command is not found. */
  help: string;
  run(line: string, io: TerminalIO, signal: AbortSignal): Promise<number>;
  complete(line: string): Completion;
}

export function terminalBackend(sets: CommandSet[]): TerminalBackend {
  const words = sets.flatMap((s) => s.words).sort();
  const owner = (word: string) => sets.find((s) => s.words.includes(word));
  return {
    run(line, io, signal) {
      const word = line.trim().split(/\s+/)[0];
      if (!word) return Promise.resolve(0);
      const set = owner(word);
      if (set) return set.run(line, io, signal);
      io.err(`${word}: command not found. Commands that work here:`);
      for (const s of sets) for (const l of s.help.split('\n')) io.err(l);
      return Promise.resolve(1);
    },
    complete(line) {
      const trimmed = line.trimStart();
      if (!/\s/.test(trimmed)) {
        const matches = words.filter((w) => w.startsWith(trimmed));
        if (matches.length === 1) return { line: `${matches[0]} `, options: [] };
        if (matches.length === 0) return { line, options: [] };
        let prefix = matches[0];
        for (const m of matches) while (!m.startsWith(prefix)) prefix = prefix.slice(0, -1);
        return { line: prefix.length > trimmed.length ? prefix : line, options: matches };
      }
      const set = owner(trimmed.split(/\s+/)[0]);
      return set ? set.complete(line) : { line, options: [] };
    },
  };
}
