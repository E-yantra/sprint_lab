// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { Terminal, type TerminalBackend } from '../../../src/ui/terminal';

let calls: string[];
let term: Terminal;
const flush = () => new Promise((r) => setTimeout(r, 0));

const backend: TerminalBackend = {
  async run(line, io, signal) {
    calls.push(line);
    if (line === 'ros2 topic echo /x') {
      io.out('data: 1');
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      io.out('stopped');
      return 0;
    }
    if (line.startsWith('bad')) {
      io.err('oops');
      return 1;
    }
    io.out(`ran ${line}`);
    return 0;
  },
  complete: (line) => (line === 'ros2 to' ? { line: 'ros2 topic ', options: [] }
    : line === 'ros2 topic ' ? { line, options: ['echo', 'list'] } : { line, options: [] }),
};

const input = () => term.element.querySelector<HTMLInputElement>('input[aria-label="Terminal command"]')!;
const key = (k: string, opts: KeyboardEventInit = {}) =>
  input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));
const type = async (line: string) => {
  input().value = line;
  key('Enter');
  await flush();
};
const lines = (cls: string) => [...term.element.querySelectorAll(`.terminal-output .${cls}`)].map((e) => e.textContent);

beforeEach(() => {
  calls = [];
  term = new Terminal(backend);
  document.body.replaceChildren(term.element);
});

it('runs a line on Enter and prints the prompt, output and errors', async () => {
  await type('ros2 node list');
  await type('bad thing');
  expect(calls).toEqual(['ros2 node list', 'bad thing']);
  expect(lines('cmd')).toEqual(['$ ros2 node list', '$ bad thing']);
  expect(lines('out')).toEqual(['ran ros2 node list']);
  expect(lines('err')).toEqual(['oops']);
  expect(input().value).toBe('');
});

it('recalls history with the arrow keys, without repeating duplicates', async () => {
  await type('ros2 a');
  await type('ros2 b');
  await type('ros2 b');
  key('ArrowUp');
  expect(input().value).toBe('ros2 b');
  key('ArrowUp');
  expect(input().value).toBe('ros2 a');
  key('ArrowDown');
  key('ArrowDown');
  expect(input().value).toBe('');
});

it('completes with Tab and lists the options', () => {
  input().value = 'ros2 to';
  key('Tab');
  expect(input().value).toBe('ros2 topic ');
  key('Tab');
  expect(lines('hint').at(-1)).toBe('echo  list');
});

it('runs one command at a time and stops it with Ctrl-C', async () => {
  await type('ros2 topic echo /x');
  expect(term.busy).toBe(true);
  expect(input().readOnly).toBe(true);
  await type('ros2 node list'); // ignored while busy
  expect(calls).toEqual(['ros2 topic echo /x']);
  key('c', { ctrlKey: true });
  await flush();
  expect(term.busy).toBe(false);
  expect(input().readOnly).toBe(false);
  expect(lines('out')).toEqual(['data: 1', 'stopped']);
  expect(lines('cmd').at(-1)).toBe('^C');
});

it('Ctrl-C with nothing running clears the line; clear and Ctrl-L empty the output', async () => {
  input().value = 'ros2 half typed';
  key('c', { ctrlKey: true });
  expect(input().value).toBe('');
  expect(lines('cmd').at(-1)).toBe('$ ros2 half typed^C');
  await type('ros2 x');
  await type('clear');
  expect(term.text()).toBe('');
  await type('ros2 y');
  key('l', { ctrlKey: true });
  expect(term.text()).toBe('');
  expect(calls).toEqual(['ros2 x', 'ros2 y']);
});

it('shows the newest output when revealed after output arrived while hidden', async () => {
  const out = term.element.querySelector<HTMLElement>('.terminal-output')!;
  const box = { clientHeight: 0, scrollHeight: 0 };
  Object.defineProperty(out, 'clientHeight', { configurable: true, get: () => box.clientHeight });
  Object.defineProperty(out, 'scrollHeight', { configurable: true, get: () => box.scrollHeight });
  Object.defineProperty(out, 'scrollTop', { configurable: true, writable: true, value: 0 });
  box.scrollHeight = 800;
  await type('ros2 node list');
  box.clientHeight = 150;
  term.reveal();
  expect(out.scrollTop).toBe(800);
});

it('mixes log lines into the output and can hide them', async () => {
  term.log('warn', '[WARN] [1.000000000] [arm_controller]: careful');
  await type('ros2 node list');
  term.log('error', '[ERROR] [2.000000000] [gripper_controller]: no');
  expect([...term.element.querySelectorAll('.terminal-output .log')].map((e) => [e.className, e.textContent])).toEqual([
    ['log warn', '[WARN] [1.000000000] [arm_controller]: careful'],
    ['log error', '[ERROR] [2.000000000] [gripper_controller]: no'],
  ]);
  expect(term.logsVisible).toBe(true);
  term.setLogsVisible(false);
  expect(term.element.classList.contains('hide-logs')).toBe(true);
  expect(term.logsVisible).toBe(false);
  term.setLogsVisible(true);
  expect(term.element.classList.contains('hide-logs')).toBe(false);
});

it('shows program output and notices, which the Logs toggle does not hide', () => {
  term.output('out', 'hello');
  term.output('err', 'Traceback');
  term.output('system', '▶ Running main.py');
  term.log('info', '[INFO] [0.0] [n]: hi');
  term.setLogsVisible(false);
  const lines = [...term.element.querySelectorAll<HTMLElement>('.prog')];
  expect(lines.map((l) => [l.className, l.textContent])).toEqual([
    ['prog out', 'hello'], ['prog err', 'Traceback'], ['prog system', '▶ Running main.py'],
  ]);
  expect(term.element.classList.contains('hide-logs')).toBe(true);
  expect(term.text()).toContain('Traceback');
});

it('keeps up with a print flood: renders per frame, keeps the newest lines and says how many it skipped', async () => {
  for (let i = 0; i < 20000; i += 1) term.output('out', `line ${i}`);
  expect(term.element.querySelectorAll('.prog').length).toBe(0); // nothing rendered line by line
  await new Promise((r) => setTimeout(r, 50));
  const lines = [...term.element.querySelectorAll<HTMLElement>('.prog')];
  expect(lines.length).toBeLessThanOrEqual(2001);
  expect(lines.at(-1)!.textContent).toBe('line 19999');
  expect(term.text()).toMatch(/… \d+ lines skipped/);
});

it('keeps program output and logs in order', () => {
  term.output('out', 'first');
  term.log('info', 'second');
  term.output('out', 'third');
  term.log('info', 'fourth');
  expect(term.text().split('\n').slice(-4)).toEqual(['first', 'second', 'third', 'fourth']);
});

it('says on start that it runs ros2 and the mosquitto commands', () => {
  expect(term.element.textContent).toContain('Type ros2, mosquitto_sub or mosquitto_pub commands here, e.g. ros2 topic list.');
});


it('paste puts a command at the prompt and focuses it, without running it; Enter runs it', async () => {
  input().value = 'half typed';
  term.paste('ros2 node list');
  expect(input().value).toBe('ros2 node list');
  expect(document.activeElement).toBe(input());
  expect(input().selectionStart).toBe('ros2 node list'.length);
  expect(calls).toEqual([]);
  key('Enter');
  await flush();
  expect(calls).toEqual(['ros2 node list']);
});
