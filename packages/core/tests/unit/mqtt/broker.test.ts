import { expect, it, vi } from 'vitest';
import { MqttBroker, MqttError, type BrokerMessage } from '../../../src/mqtt/broker';

const text = (m: BrokerMessage) => new TextDecoder().decode(m.payload);

it('delivers to matching subscriptions, once per client, in publish order', () => {
  const broker = new MqttBroker();
  const sub = broker.connect('sub');
  const got: string[] = [];
  sub.onMessage((m) => got.push(`${m.topic}=${text(m)}`));
  sub.subscribe('pacbot/#');
  sub.subscribe('pacbot/sensors'); // overlaps: still one delivery
  const pub = broker.connect('pub');
  pub.publish('pacbot/sensors', '{"fl": 0.1}');
  pub.publish('other/topic', 'x');
  pub.publish('pacbot/wheel_vel', new Uint8Array([123, 125]));
  expect(got).toEqual(['pacbot/sensors={"fl": 0.1}', 'pacbot/wheel_vel={}']);
});

it('reports the lower of the subscription and publish QoS, and live messages are not retained', () => {
  const broker = new MqttBroker();
  const sub = broker.connect('sub');
  const got: BrokerMessage[] = [];
  sub.onMessage((m) => got.push(m));
  sub.subscribe('t', 1);
  broker.connect('pub').publish('t', 'a', { qos: 2, retain: true });
  expect(got[0]).toMatchObject({ topic: 't', qos: 1, retain: false });
});

it('keeps one retained message per topic, gives it to late subscribers, and clears it with an empty one', () => {
  const broker = new MqttBroker();
  const pub = broker.connect('pub');
  pub.publish('robot/pose', 'old', { retain: true });
  pub.publish('robot/pose', 'new', { retain: true });
  pub.publish('bot/cmd', '1', { retain: true });
  const late = broker.connect('late');
  const got: BrokerMessage[] = [];
  late.onMessage((m) => got.push(m));
  late.subscribe('#');
  expect(got.map((m) => [m.topic, text(m), m.retain])).toEqual([['robot/pose', 'new', true], ['bot/cmd', '1', true]]);
  pub.publish('robot/pose', '', { retain: true }); // delivered live, and clears the topic
  expect(got.at(-1)).toMatchObject({ topic: 'robot/pose', retain: false });
  expect(got.at(-1)!.payload.length).toBe(0);
  const later: string[] = [];
  const c = broker.connect('later');
  c.onMessage((m) => later.push(m.topic));
  c.subscribe('#');
  expect(later).toEqual(['bot/cmd']);
});

it('a client receives its own publications, and nested publishes are delivered in order', () => {
  const broker = new MqttBroker();
  const echo = broker.connect('echo');
  const got: string[] = [];
  echo.onMessage((m) => {
    got.push(text(m));
    if (text(m) === 'ping') echo.publish('loop', 'pong');
  });
  echo.subscribe('loop');
  echo.publish('loop', 'ping');
  echo.publish('loop', 'last');
  expect(got).toEqual(['ping', 'pong', 'last']); // pong was published before last
});

it('a second client with the same id takes over: the first is disconnected and told why', () => {
  const broker = new MqttBroker();
  const first = broker.connect('Controller');
  const reasons: string[] = [];
  first.onDisconnect((r) => reasons.push(r));
  const second = broker.connect('Controller');
  expect(first.connected).toBe(false);
  expect(second.connected).toBe(true);
  expect(reasons).toEqual(['another client connected with the same id']);
  expect(() => first.publish('t', 'x')).toThrow(MqttError);
});

it('gives clients without an id their own, and stops delivering after disconnect or unsubscribe', () => {
  const broker = new MqttBroker();
  const a = broker.connect();
  const b = broker.connect('');
  expect(a.id).not.toBe(b.id);
  const got: string[] = [];
  a.onMessage((m) => got.push(text(m)));
  a.subscribe('t');
  b.publish('t', '1');
  a.unsubscribe('t');
  b.publish('t', '2');
  a.subscribe('t');
  a.disconnect();
  b.publish('t', '3');
  expect(got).toEqual(['1']);
});

it('rejects invalid topics and filters with the rule broken', () => {
  const c = new MqttBroker().connect('c');
  expect(() => c.publish('a/+', 'x')).toThrow(/Invalid topic "a\/\+": a topic to publish to cannot contain the wildcards/);
  expect(() => c.subscribe('a/#/b')).toThrow(/Invalid subscription filter "a\/#\/b"/);
});

it('lists topics, counts deliveries, and reset clears retained messages and disconnects everyone', () => {
  const broker = new MqttBroker();
  const changes = vi.fn();
  broker.onChange(changes);
  const sub = broker.connect('sub');
  const reasons: string[] = [];
  sub.onDisconnect((r) => reasons.push(r));
  sub.subscribe('#');
  sub.publish('b/topic', 'x', { retain: true });
  sub.publish('a/topic', 'y');
  expect(broker.topics()).toEqual(['a/topic', 'b/topic']);
  expect(changes).toHaveBeenCalled();
  expect(broker.stats()).toEqual([{ id: 'sub', subscriptions: ['#'], delivered: 2 }]);
  broker.reset('the exercise changed');
  expect(reasons).toEqual(['the exercise changed']);
  expect(broker.topics()).toEqual([]);
  const fresh = broker.connect('fresh');
  const got: string[] = [];
  fresh.onMessage((m) => got.push(m.topic));
  fresh.subscribe('#');
  expect(got).toEqual([]);
});

it('a throwing message handler does not stop delivery to others', () => {
  const broker = new MqttBroker();
  const errors: unknown[] = [];
  broker.onError = (e) => errors.push(e);
  const bad = broker.connect('bad');
  bad.onMessage(() => { throw new Error('boom'); });
  bad.subscribe('t');
  const good = broker.connect('good');
  const got: string[] = [];
  good.onMessage((m) => got.push(text(m)));
  good.subscribe('t');
  good.publish('t', 'still delivered');
  expect(got).toEqual(['still delivered']);
  expect(errors).toHaveLength(1);
});

it('a throwing disconnect handler does not stop reset() or the other clients\' handlers', () => {
  const broker = new MqttBroker();
  const errors: unknown[] = [];
  broker.onError = (e) => errors.push(e);
  const a = broker.connect('a');
  a.onDisconnect(() => { throw new Error('boom'); });
  const b = broker.connect('b');
  const told: string[] = [];
  b.onDisconnect((r) => told.push(r));
  a.publish('kept', 'x', { retain: true });
  broker.reset('the exercise changed');
  expect(told).toEqual(['the exercise changed']);
  expect(broker.stats()).toEqual([]);
  expect(broker.topics()).toEqual([]);
  expect(errors).toHaveLength(1);
});

it('remembers only the 1000 newest topics it has seen; retained topics are always listed', () => {
  const broker = new MqttBroker();
  const c = broker.connect('c');
  c.publish('keep/retained', 'x', { retain: true });
  for (let i = 0; i < 1500; i += 1) c.publish(`t/${i}`, 'x');
  const topics = broker.topics();
  expect(topics).toContain('keep/retained');
  expect(topics).toContain('t/1499');
  expect(topics).not.toContain('t/499');
  expect(topics).toHaveLength(1001);
});

