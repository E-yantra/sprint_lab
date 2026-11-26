import { expect, it, vi } from 'vitest';
import { terminalBackend, type CommandSet } from '../../../src/ui/terminal-commands';

const set = (words: string[], help: string): CommandSet & { runs: string[] } => {
  const runs: string[] = [];
  return {
    words,
    help,
    runs,
    run: vi.fn(async (line: string) => {
      runs.push(line);
      return 0;
    }),
    complete: (line: string) => ({ line: `${line}!`, options: [] }),
  };
};

it('routes each line by its first word, and lists every command for an unknown one', async () => {
  const ros = set(['ros2'], 'ros2 commands available in the browser:\n  ros2 topic list');
  const mqtt = set(['mosquitto_sub', 'mosquitto_pub'], 'MQTT commands:\n  mosquitto_sub -t <topic>');
  const backend = terminalBackend([ros, mqtt]);
  const lines: string[] = [];
  const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(`ERR ${l}`) };
  const s = new AbortController().signal;
  await backend.run('ros2 topic list', io, s);
  await backend.run('  mosquitto_sub -t a', io, s);
  expect(ros.runs).toEqual(['ros2 topic list']);
  expect(mqtt.runs).toEqual(['  mosquitto_sub -t a']);
  expect(await backend.run('ls -l', io, s)).toBe(1);
  expect(lines).toEqual([
    'ERR ls: command not found. Commands that work here:',
    'ERR ros2 commands available in the browser:',
    'ERR   ros2 topic list',
    'ERR MQTT commands:',
    'ERR   mosquitto_sub -t <topic>',
  ]);
  expect(await backend.run('   ', io, s)).toBe(0);
});

it('completes command names itself and the rest through the command set', () => {
  const backend = terminalBackend([set(['ros2'], ''), set(['mosquitto_sub', 'mosquitto_pub'], '')]);
  expect(backend.complete('')).toEqual({ line: '', options: ['mosquitto_pub', 'mosquitto_sub', 'ros2'] });
  expect(backend.complete('r')).toEqual({ line: 'ros2 ', options: [] });
  expect(backend.complete('mos')).toEqual({ line: 'mosquitto_', options: ['mosquitto_pub', 'mosquitto_sub'] });
  expect(backend.complete('mosquitto_sub -t a')).toEqual({ line: 'mosquitto_sub -t a!', options: [] });
  expect(backend.complete('xyz q')).toEqual({ line: 'xyz q', options: [] });
});
