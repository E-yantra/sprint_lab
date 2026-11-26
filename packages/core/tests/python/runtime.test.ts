import { afterAll, beforeAll, expect, it } from 'vitest';
import { PyHarness } from './harness';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let py: PyHarness;
/** Waits 10 s before forcing a stop, so a slow interrupt on a busy machine still counts as an interrupt. */
let patient: PyHarness;
beforeAll(async () => {
  py = new PyHarness();
  patient = new PyHarness(undefined, { stopGraceMs: 10_000 });
  await Promise.all([py.start(), patient.start()]);
}, 60_000);
afterAll(() => {
  py.dispose();
  patient.dispose();
});

it('runs a program and streams what it prints', async () => {
  expect(await py.exec('print("hello")\nprint(1 + 1)')).toEqual(['hello', '2']);
});

it('runs Python 3.14, the same version as Ubuntu 26.04', async () => {
  expect(await py.exec('import sys\nprint(sys.version_info[:2])')).toEqual(['(3, 14)']);
});

it('prints appear while the program is still running', async () => {
  const running = py.run('import time\nprint("first")\ntime.sleep(1.0)\nprint("second")');
  await py.waitFor('first', 900);
  expect(py.text()).not.toContain('second');
  expect((await running).ok).toBe(true);
  expect(py.text()).toContain('second');
});

it('reports an error with a traceback trimmed to the participant\'s files, and the line', async () => {
  const result = await py.run('import helper\nhelper.boom()\n', { 'helper.py': 'def boom():\n    x = 1\n    raise ValueError("bad value")\n' });
  expect(result.ok).toBe(false);
  expect(result.error).toMatchObject({ type: 'ValueError', message: 'bad value', file: 'helper.py', line: 3 });
  expect(result.error!.traceback).toBe([
    'Traceback (most recent call last):',
    '  File "main.py", line 2, in <module>',
    '    helper.boom()',
    '  File "helper.py", line 3, in boom',
    '    raise ValueError("bad value")',
    'ValueError: bad value',
  ].join('\n'));
});

it('points at the line of a syntax error', async () => {
  const result = await py.run('x = 1\nif x\n    print(x)\n');
  expect(result.error).toMatchObject({ type: 'SyntaxError', file: 'main.py', line: 2 });
  expect(result.error!.traceback).toContain('File "main.py", line 2');
  expect(result.error!.traceback).not.toContain('/home/pyodide');
});

it('forgets the participant\'s modules between runs, so edits take effect', async () => {
  expect(await py.exec('import helper\nprint(helper.N)', { 'helper.py': 'N = 1\n' })).toEqual(['1']);
  expect(await py.exec('import helper\nprint(helper.N)', { 'helper.py': 'N = 2\n' })).toEqual(['2']);
});

it('a SIGINT handler a program installs does not outlive its run: the next Stop still interrupts', async () => {
  expect(await patient.exec('import signal\nsignal.signal(signal.SIGINT, lambda s, f: print("swallowed"))\nprint("installed")')).toEqual(['installed']);
  const running = patient.run('print("started")\nwhile True:\n    pass\n');
  await patient.waitFor('started');
  const result = await patient.stop(running);
  expect(result).toMatchObject({ ok: true, stopped: true });
  expect(result.forced).toBeUndefined();
  expect(patient.text()).not.toContain('swallowed');
}, 30_000);

it('Stop interrupts a runaway loop, without a forced restart, and the next run works', async () => {
  const running = patient.run('print("started")\nwhile True:\n    pass\n');
  await patient.waitFor('started');
  const result = await patient.stop(running);
  expect(result).toMatchObject({ ok: true, stopped: true });
  expect(result.forced).toBeUndefined();
  expect(await patient.exec('print("again")')).toEqual(['again']);
});

it('Stop also ends a program blocked waiting for the page', async () => {
  const running = py.run('from simlab import bridge\nprint("started")\nwhile True:\n    bridge.idle(10)\n');
  await py.waitFor('started');
  const result = await py.stop(running);
  expect(result).toMatchObject({ stopped: true });
  expect(result.forced).toBeUndefined();
});

it('terminates a program that ignores KeyboardInterrupt, then starts Python afresh', async () => {
  const running = py.run('print("started")\nwhile True:\n    try:\n        while True:\n            pass\n    except KeyboardInterrupt:\n        pass\n');
  await py.waitFor('started');
  const result = await py.stop(running);
  expect(result).toMatchObject({ ok: true, stopped: true, forced: true });
  expect(py.text('system')).toContain('Python was stopped forcibly');
  expect(py.runtime.state).toBe('loading');
  await py.runtime.load();
  expect(await py.exec('print("fresh")')).toEqual(['fresh']);
}, 60_000);

it('Stop while Python is still loading cancels the waiting run', async () => {
  py.runtime.dispose(); // throw the worker away: the next run must wait for a fresh one
  const waiting = py.run('print("should not run")');
  expect(py.runtime.state).toBe('loading');
  py.runtime.stop();
  expect(await waiting).toMatchObject({ ok: true, stopped: true });
  expect(py.text()).not.toContain('should not run');
  await py.runtime.load();
  expect(await py.exec('print("after")')).toEqual(['after']);
}, 60_000);

it('imports numpy from the app\'s own files', async () => {
  expect(await py.exec('import numpy as np\nprint(int(np.array([1, 2]).sum()))')).toEqual(['3']);
}, 60_000);

it('imports OpenCV (Hola the Explorer\'s camera tasks) from the app\'s own files', async () => {
  expect(await py.exec('import cv2\nprint(cv2.__version__)')).toEqual(['4.11.0']);
}, 90_000);

it('gives Python the sim time and a link to the graph, and cleans up after the run', async () => {
  py.speed = 0;
  py.setTime(12.5);
  const out = await py.exec('from simlab import bridge\nprint(bridge.sim_time())\nn = bridge.call("node", name="probe")\nprint(n["fqn"])');
  expect(out).toEqual(['12.5', '/probe']);
  expect(py.graph.nodes().some((n) => n.fqn === '/probe')).toBe(false);
  py.speed = 1;
});

it('turns a refused graph request into a Python exception', async () => {
  const out = await py.exec('from simlab import bridge\ntry:\n    bridge.call("node", name="9bad")\nexcept ValueError as e:\n    print("ValueError", e)');
  expect(out[0]).toMatch(/^ValueError Invalid node name "9bad"/);
});

it('a program that stops reading never blocks the page', async () => {
  const pub = py.graph.createPublisher(py.graph.addNode('flood', '/', 'test'), '/flood', 'std_msgs/msg/String');
  const running = py.run([
    'from simlab import bridge',
    'h = bridge.call("node", name="sleeper")',
    'bridge.call("subscription", node=h["id"], topic="/flood", type="std_msgs/msg/String")',
    'print("subscribed")',
    'import time',
    'time.sleep(30)',
  ].join('\n'));
  await py.waitFor('subscribed');
  const big = 'x'.repeat(10_000);
  const t0 = Date.now();
  for (let i = 0; i < 1000; i += 1) pub.publish({ data: big }); // 10 MB: more than the 4 MiB inbox holds
  expect(Date.now() - t0).toBeLessThan(5000);
  expect((await py.stop(running)).stopped).toBe(true);
}, 30_000);

it('Stop interrupts time.sleep() without a forced restart', async () => {
  const running = py.run('import time\nprint("started")\ntime.sleep(30)\n');
  await py.waitFor('started');
  const t0 = Date.now();
  const result = await py.stop(running);
  expect(Date.now() - t0).toBeLessThan(10_000); // well before the 30 s sleep ends
  expect(result).toMatchObject({ stopped: true });
  expect(result.forced).toBeUndefined();
});

it('a program that catches KeyboardInterrupt still reports Stop as stopped', async () => {
  const running = py.run('import time\nprint("started")\ntry:\n    time.sleep(5)\nexcept KeyboardInterrupt:\n    pass\nprint("cleaned up")\n');
  await py.waitFor('started');
  expect(await py.stop(running)).toMatchObject({ ok: true, stopped: true });
  expect(py.text('out')).toContain('cleaned up');
});

it('Stop right after Run reports a stop, not an internal error', async () => {
  const running = py.run('import time\ntime.sleep(2)\n');
  for (let i = 0; i < 3; i += 1) await Promise.resolve();
  py.runtime.stop();
  const result = await running;
  expect(result.error).toBeUndefined();
  expect(result.stopped).toBe(true);
  expect(result.forced).toBeUndefined();
});

it('after a fatal Pyodide error Python restarts, and the next run works', async () => {
  const result = await py.run('import sys\nsys.setrecursionlimit(10**6)\ndef f(n):\n    return f(n + 1)\nf(0)\n');
  expect(result.ok).toBe(false);
  expect(py.text('err')).toMatch(/Python crashed/);
  await py.runtime.load();
  expect(await py.exec('print("after")')).toEqual(['after']);
}, 60_000);

it('batches a print flood into few messages and keeps every line in order', async () => {
  const before = py.messages;
  const out = await py.exec('for i in range(100000):\n    print(i)\n');
  expect(out).toHaveLength(100000);
  expect(out.at(-1)).toBe('99999');
  expect(py.messages - before).toBeLessThan(2000);
}, 60_000);

it('a message too big for the inbox is dropped with a note, and later ones still arrive', async () => {
  const pub = py.graph.createPublisher(py.graph.addNode('big_src', '/', 'test'), '/big', 'std_msgs/msg/String');
  const running = py.run([
    'import rclpy',
    'from std_msgs.msg import String',
    'rclpy.init()',
    "node = rclpy.create_node('big_sub')",
    'def on_msg(m):',
    "    print('got', len(m.data))",
    '    raise KeyboardInterrupt',
    "node.create_subscription(String, '/big', on_msg, 10)",
    "print('ready')",
    'try:',
    '    rclpy.spin(node)',
    'except KeyboardInterrupt:',
    '    pass',
  ].join('\n'));
  await py.waitFor('ready');
  pub.publish({ data: 'x'.repeat(5_000_000) });
  pub.publish({ data: 'small' });
  expect((await running).error, py.text()).toBeUndefined();
  expect(py.text('out')).toContain('got 5');
  expect(py.text('out')).not.toContain('got 5000000');
  expect(py.text('system')).toContain('A 5.0 MB message was dropped: Python takes at most 4 MiB at once.');
}, 30_000);

it('a service response too big for the inbox fails the call instead of hanging', async () => {
  const ts = py.graph.addNode('big_srv_node', '/', 'test');
  py.graph.createService(ts, '/big_trigger', 'std_srvs/srv/Trigger', () => ({ success: true, message: 'y'.repeat(5_000_000) }));
  const out = await py.exec([
    'import rclpy',
    'from std_srvs.srv import Trigger',
    'rclpy.init()',
    "node = rclpy.create_node('big_client')",
    "client = node.create_client(Trigger, '/big_trigger')",
    'future = client.call_async(Trigger.Request())',
    'rclpy.spin_until_future_complete(node, future, timeout_sec=10)',
    'print(type(future.exception()).__name__, future.exception())',
    'rclpy.shutdown()',
  ].join('\n'));
  expect(out.at(-1)).toBe('RuntimeError The response is 5.0 MB: Python takes at most 4 MiB at once.');
}, 30_000);

const settled = <T>(promise: Promise<T>) => Promise.race([
  promise.then(() => 'settled', () => 'settled'),
  sleep(5000).then(() => 'still pending'),
]);

it('dispose() during a run ends the run as stopped, and Python can start again', async () => {
  const running = py.run('print("started")\nwhile True:\n    pass\n');
  await py.waitFor('started');
  py.runtime.dispose();
  expect(await settled(running)).toBe('settled');
  expect(await running).toMatchObject({ ok: true, stopped: true });
  expect(py.runtime.state).toBe('idle');
  await py.runtime.load();
  expect(await py.exec('print("after")')).toEqual(['after']);
}, 60_000);

it('dispose() while Python loads rejects the load instead of leaving it pending', async () => {
  py.runtime.dispose();
  const loading = py.runtime.load();
  py.runtime.dispose();
  expect(await settled(loading)).toBe('settled');
  await expect(loading).rejects.toThrow('Python was shut down');
  await py.runtime.load();
  expect(await py.exec('print("again")')).toEqual(['again']);
}, 60_000);

