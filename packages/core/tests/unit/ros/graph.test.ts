import { describe, expect, it, vi } from 'vitest';
import { Graph, GraphError, LogLevel } from '../../../src/ros/graph';
import { testInterfaces } from '../../helpers';

const make = () => new Graph(testInterfaces());

describe('nodes', () => {
  it('adds nodes with a /rosout publisher and removes them with their endpoints', () => {
    const g = make();
    const a = g.addNode('talker', 'robot', 'test');
    expect(a.fqn).toBe('/robot/talker');
    g.createPublisher(a, 'chatter', 'std_msgs/String');
    expect(g.topics().map((t) => t.name)).toEqual(['/robot/chatter', '/rosout']);
    g.removeNode(a.id);
    expect(g.nodes()).toEqual([]);
    expect(g.topics()).toEqual([]);
  });

  it('removes every node of an owner', () => {
    const g = make();
    g.addNode('a', '/', 'python');
    g.addNode('b', '/', 'python');
    g.addNode('c', '/', 'sim');
    g.removeOwner('python');
    expect(g.nodes().map((n) => n.name)).toEqual(['c']);
  });
});

describe('QoS, as DDS applies it', () => {
  const qos = (reliability: 'reliable' | 'best_effort', durability: 'volatile' | 'transient_local', depth = 10) =>
    ({ history: 'keep_last' as const, depth, reliability, durability });

  it('a transient-local publisher keeps its last `depth` messages for transient-local subscribers that join later', () => {
    const g = make();
    const n = g.addNode('n', '/', 'test');
    const pub = g.createPublisher(n, '/map', 'std_msgs/msg/Int32', qos('reliable', 'transient_local', 2));
    for (const data of [1, 2, 3]) pub.publish({ data });
    const late: number[] = [];
    const volatileLate: number[] = [];
    g.createSubscription(n, '/map', 'std_msgs/msg/Int32', (m) => late.push(m.data as number), qos('reliable', 'transient_local'));
    g.createSubscription(n, '/map', 'std_msgs/msg/Int32', (m) => volatileLate.push(m.data as number), qos('reliable', 'volatile'));
    expect(late).toEqual([2, 3]);
    expect(volatileLate).toEqual([]);
  });

  it('an incompatible pair gets no messages, and both nodes log rclpy\'s warning', () => {
    const g = make();
    const logs: string[] = [];
    g.createSubscription(g.addNode('listener', '/', 'test'), '/rosout', 'rcl_interfaces/msg/Log', (m) => logs.push(`${m.name}: ${m.msg}`));
    const got: number[] = [];
    g.createSubscription(g.addNode('strict', '/', 'test'), '/scan', 'std_msgs/msg/Int32', (m) => got.push(m.data as number), qos('reliable', 'volatile'));
    const pub = g.createPublisher(g.addNode('sensor', '/', 'test'), '/scan', 'std_msgs/msg/Int32', qos('best_effort', 'volatile'));
    pub.publish({ data: 1 });
    expect(got).toEqual([]);
    expect(logs).toContain("strict: New publisher discovered on topic '/scan', offering incompatible QoS. "
      + 'No messages will be received from it. Last incompatible policy: RELIABILITY');
    expect(logs).toContain("sensor: New subscription discovered on topic '/scan', requesting incompatible QoS. "
      + 'No messages will be sent to it. Last incompatible policy: RELIABILITY');
    const relaxed: number[] = [];
    g.createSubscription(g.addNode('relaxed', '/', 'test'), '/scan', 'std_msgs/msg/Int32', (m) => relaxed.push(m.data as number), qos('best_effort', 'volatile'));
    pub.publish({ data: 2 });
    expect(relaxed).toEqual([2]);
  });

  it('a volatile publisher cannot feed a transient-local subscriber', () => {
    const g = make();
    const got: number[] = [];
    g.createSubscription(g.addNode('a', '/', 'test'), '/t', 'std_msgs/msg/Int32', (m) => got.push(m.data as number), qos('reliable', 'transient_local'));
    g.createPublisher(g.addNode('b', '/', 'test'), '/t', 'std_msgs/msg/Int32', qos('reliable', 'volatile')).publish({ data: 1 });
    expect(got).toEqual([]);
  });
});

describe('topics', () => {
  it('delivers completed copies to matching subscribers in order', () => {
    const g = make();
    const n = g.addNode('n', '/', 'test');
    const got: unknown[] = [];
    g.createSubscription(n, '/p', 'geometry_msgs/Point', (m) => got.push(m));
    const pub = g.createPublisher(n, '/p', 'geometry_msgs/msg/Point');
    const msg = { x: 1 };
    pub.publish(msg);
    msg.x = 99;
    pub.publish({ y: 2 });
    expect(got).toEqual([{ x: 1, y: 0, z: 0 }, { x: 0, y: 2, z: 0 }]);
    expect(pub.subscriptionCount()).toBe(1);
  });

  it('queues messages published from inside a callback instead of recursing', () => {
    const g = make();
    const n = g.addNode('n', '/', 'test');
    const order: string[] = [];
    const out = g.createPublisher(n, '/b', 'std_msgs/String');
    g.createSubscription(n, '/a', 'std_msgs/String', (m) => {
      order.push(`a:${m.data}`);
      out.publish({ data: 'from-a' });
      order.push('a-done');
    });
    g.createSubscription(n, '/b', 'std_msgs/String', (m) => order.push(`b:${m.data}`));
    g.createPublisher(n, '/a', 'std_msgs/String').publish({ data: '1' });
    expect(order).toEqual(['a:1', 'a-done', 'b:from-a']);
  });

  it('keeps delivering when one subscriber throws', () => {
    const g = make();
    g.onError = vi.fn();
    const n = g.addNode('n', '/', 'test');
    const got: unknown[] = [];
    g.createSubscription(n, '/t', 'std_msgs/Empty', () => { throw new Error('boom'); });
    g.createSubscription(n, '/t', 'std_msgs/Empty', (m) => got.push(m));
    g.createPublisher(n, '/t', 'std_msgs/Empty').publish({});
    expect(got).toEqual([{}]);
    expect(g.onError).toHaveBeenCalledOnce();
  });

  it('refuses a second type on the same topic and bad messages', () => {
    const g = make();
    const n = g.addNode('n', '/', 'test');
    const pub = g.createPublisher(n, '/t', 'std_msgs/String');
    expect(() => g.createSubscription(n, '/t', 'std_msgs/Int32', () => undefined))
      .toThrow(new GraphError('Topic /t already has type std_msgs/msg/String; cannot use std_msgs/msg/Int32 on it'));
    expect(() => pub.publish({ data: 1 })).toThrow('data: expected text, got the number 1');
  });

  it('stops delivering after destroy', () => {
    const g = make();
    const n = g.addNode('n', '/', 'test');
    const cb = vi.fn();
    const sub = g.createSubscription(n, '/t', 'std_msgs/Empty', cb);
    const pub = g.createPublisher(n, '/t', 'std_msgs/Empty');
    sub.destroy();
    pub.publish({});
    expect(cb).not.toHaveBeenCalled();
    pub.destroy();
    expect(() => pub.publish({})).toThrow('Publisher on /t was destroyed');
  });
});

describe('services', () => {
  it('calls the server and completes request and response', async () => {
    const g = make();
    const n = g.addNode('n', '/', 'test');
    g.createService(n, '~/set', 'std_srvs/SetBool', (req) => ({ success: req.data, message: 'done' }));
    const client = g.createClient(n, '/n/set', 'std_srvs/srv/SetBool');
    expect(client.isReady()).toBe(true);
    await expect(client.call({ data: true })).resolves.toEqual({ success: true, message: 'done' });
  });

  it('supports late (async) responses and reports errors', async () => {
    const g = make();
    const n = g.addNode('n', '/', 'test');
    let release!: () => void;
    g.createService(n, '/slow', 'std_srvs/Trigger', () => new Promise((r) => { release = () => r({ success: true }); }));
    const client = g.createClient(n, '/slow', 'std_srvs/Trigger');
    const pending = client.call({});
    release();
    await expect(pending).resolves.toEqual({ success: true, message: '' });
    await expect(g.createClient(n, '/missing', 'std_srvs/Trigger').call({}))
      .rejects.toThrow('Service /missing is not available');
    g.createService(n, '/bad', 'std_srvs/Trigger', () => { throw new Error('nope'); });
    await expect(g.createClient(n, '/bad', 'std_srvs/Trigger').call({})).rejects.toThrow('nope');
  });

  it('allows one server per service name', () => {
    const g = make();
    const n = g.addNode('n', '/', 'test');
    g.createService(n, '/s', 'std_srvs/Trigger', () => ({}));
    expect(() => g.createService(n, '/s', 'std_srvs/Trigger', () => ({})))
      .toThrow('Service /s already has a server (/n)');
  });
});

describe('logging and change events', () => {
  it('publishes logs on /rosout with the node name and the graph clock', () => {
    const g = make();
    g.now = () => ({ sec: 7, nanosec: 0 });
    const n = g.addNode('ctrl', '/', 'test');
    const logs: Array<Record<string, unknown>> = [];
    g.createSubscription(g.addNode('listener', '/', 'test'), '/rosout', 'rcl_interfaces/msg/Log', (m) => logs.push(m));
    g.log(n, LogLevel.WARN, 'careful');
    expect(logs[0]).toMatchObject({ stamp: { sec: 7, nanosec: 0 }, level: 30, name: 'ctrl', msg: 'careful' });
  });

  it('notifies listeners when the graph changes', () => {
    const g = make();
    const cb = vi.fn();
    const off = g.onChange(cb);
    g.addNode('n', '/', 'test');
    expect(cb).toHaveBeenCalled();
    off();
    cb.mockClear();
    g.addNode('m', '/', 'test');
    expect(cb).not.toHaveBeenCalled();
  });
});
