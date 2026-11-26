import { beforeEach, expect, it, vi } from 'vitest';
import { PythonController, type PythonView, type RuntimeLike } from '../../../src/python/controller';
import type { PythonState, RunResult } from '../../../src/python/runtime';
import type { PythonStatus } from '../../../src/ui/editor-group';

class FakeRuntime implements RuntimeLike {
  state: PythonState = 'idle';
  error = '';
  finish: (r: RunResult) => void = () => undefined;
  load = vi.fn(async () => { this.state = 'ready'; });
  stop = vi.fn();
  run = vi.fn((_files: Record<string, string>, _main: string) => {
    this.state = 'running';
    return new Promise<RunResult>((resolve) => { this.finish = (r) => { this.state = 'ready'; resolve(r); }; });
  });
}

let rt: FakeRuntime;
let statuses: Array<[PythonStatus, string]>;
let out: Array<[string, string]>;
let errors: Array<[string, number]>;
let driving: boolean[];
let view: PythonView;
const program = { files: { 'main.py': 'print(1)' }, main: 'main.py' };

beforeEach(() => {
  rt = new FakeRuntime();
  statuses = [];
  out = [];
  errors = [];
  driving = [];
  view = {
    setStatus: (s, d) => statuses.push([s, d]),
    output: (stream, text) => out.push([stream, text]),
    showError: (file, line) => errors.push([file, line]),
    setDriving: (d) => driving.push(d),
  };
});

it('without a runtime, Python is unavailable and says why', () => {
  const c = new PythonController(null, view, 'needs https');
  expect(statuses.at(-1)).toEqual(['unavailable', 'needs https']);
  c.exerciseOpened(true);
  expect(statuses.at(-1)).toEqual(['unavailable', 'needs https']);
  expect(c.running).toBe(false);
});

it('loads Python when a Python exercise opens, and reports the runtime state', async () => {
  const c = new PythonController(rt, view, '');
  c.exerciseOpened(false);
  expect(rt.load).not.toHaveBeenCalled();
  c.exerciseOpened(true);
  expect(rt.load).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  c.onState();
  expect(statuses.at(-1)).toEqual(['ready', '']);
});

it('runs a program: drives the arm meanwhile, frames the output, and reports a clean end', async () => {
  rt.state = 'ready';
  const c = new PythonController(rt, view, '');
  const done = c.run(program);
  expect(rt.run).toHaveBeenCalledWith(program.files, 'main.py');
  expect(driving).toEqual([true]);
  expect(c.running).toBe(true);
  rt.finish({ ok: true, stopped: false });
  await done;
  expect(driving).toEqual([true, false]);
  expect(out).toEqual([['system', '▶ Running main.py'], ['system', '■ main.py finished']]);
});

it('shows a failed run\'s traceback and marks its line', async () => {
  rt.state = 'ready';
  const c = new PythonController(rt, view, '');
  const done = c.run(program);
  rt.finish({ ok: false, stopped: false, error: { type: 'ValueError', message: 'bad', traceback: 'Traceback...\nValueError: bad', file: 'helper.py', line: 3 } });
  await done;
  expect(out).toContainEqual(['err', 'Traceback...\nValueError: bad']);
  expect(out.at(-1)).toEqual(['system', '■ main.py ended with an error']);
  expect(errors).toEqual([['helper.py', 3]]);
});

it('Stop stops the runtime, and a stopped run says so', async () => {
  rt.state = 'ready';
  const c = new PythonController(rt, view, '');
  const done = c.run(program);
  c.stop();
  expect(rt.stop).toHaveBeenCalled();
  rt.finish({ ok: true, stopped: true });
  await done;
  expect(out.at(-1)).toEqual(['system', '■ main.py stopped']);
});

it('opening another exercise stops a running program', () => {
  rt.state = 'running';
  new PythonController(rt, view, '').exerciseOpened(false);
  expect(rt.stop).toHaveBeenCalled();
});

it('does nothing on Run unless Python is ready', async () => {
  rt.state = 'loading';
  await new PythonController(rt, view, '').run(program);
  expect(rt.run).not.toHaveBeenCalled();
});

it('maps runtime states to editor statuses, with the load error when it failed', () => {
  const c = new PythonController(rt, view, '');
  const map: Array<[PythonState, PythonStatus]> = [
    ['idle', 'loading'], ['loading', 'loading'], ['ready', 'ready'], ['running', 'running'], ['stopping', 'stopping'], ['failed', 'failed'],
  ];
  for (const [state, status] of map) {
    rt.state = state;
    rt.error = state === 'failed' ? 'HTTP 404' : '';
    c.onState();
    expect(statuses.at(-1)).toEqual([status, rt.error]);
  }
});
