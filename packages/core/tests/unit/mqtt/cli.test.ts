import { beforeEach, expect, it } from 'vitest';
import { MqttBroker } from '../../../src/mqtt/broker';
import { createMqttCli, MQTT_HELP } from '../../../src/mqtt/cli';

let broker: MqttBroker;
let out: string[];
const io = { out: (l: string) => out.push(l), err: (l: string) => out.push(`ERR ${l}`) };
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  broker = new MqttBroker();
  out = [];
});

it('mosquitto_pub publishes a message, retained with -r, and -r -n clears it', async () => {
  const cli = createMqttCli(broker);
  expect(await cli.run('mosquitto_pub -h localhost -t eyrc/pacbot/test -m "hello pacbot" -r', io, new AbortController().signal)).toBe(0);
  const got: string[] = [];
  const c = broker.connect('probe');
  c.onMessage((m) => got.push(new TextDecoder().decode(m.payload)));
  c.subscribe('eyrc/pacbot/test');
  expect(got).toEqual(['hello pacbot']);
  await cli.run('mosquitto_pub -t eyrc/pacbot/test -r -n', io, new AbortController().signal);
  const later: string[] = [];
  const d = broker.connect('probe2');
  d.onMessage((m) => later.push(m.topic));
  d.subscribe('eyrc/pacbot/test');
  expect(later).toEqual([]);
});

it('mosquitto_sub prints payloads (with -v the topic too) until -C or Ctrl-C', async () => {
  const cli = createMqttCli(broker);
  const ctrl = new AbortController();
  const running = cli.run('mosquitto_sub -t "pacbot/#" -v', io, ctrl.signal);
  await flush();
  const sim = broker.connect('sim');
  sim.publish('pacbot/sensors', '{"fl": 0.1}');
  sim.publish('other', 'not shown');
  ctrl.abort();
  expect(await running).toBe(0);
  expect(out).toEqual(['pacbot/sensors {"fl": 0.1}']);
  out = [];
  const counted = cli.run('mosquitto_sub -t a -t b -C 2', io, new AbortController().signal);
  await flush();
  sim.publish('a', '1');
  sim.publish('b', '2');
  sim.publish('a', '3');
  expect(await counted).toBe(0);
  expect(out).toEqual(['1', '2']);
});

it('mosquitto_sub shows retained messages unless -R, and prints binary payloads as hex', async () => {
  const sim = broker.connect('sim');
  sim.publish('robot/pose', '{"row": 1}', { retain: true });
  const cli = createMqttCli(broker);
  await cli.run('mosquitto_sub -t robot/pose -C 1', io, new AbortController().signal);
  expect(out).toEqual(['{"row": 1}']);
  out = [];
  const ctrl = new AbortController();
  const skipping = cli.run('mosquitto_sub -t robot/pose -R -t raw', io, ctrl.signal);
  await flush();
  sim.publish('raw', new Uint8Array([0xff, 0x00, 0x41]));
  ctrl.abort();
  await skipping;
  expect(out).toEqual(['ff0041']);
});

it('mosquitto_sub ends when the broker resets', async () => {
  const cli = createMqttCli(broker);
  const running = cli.run('mosquitto_sub -t "#"', io, new AbortController().signal);
  await flush();
  broker.reset('the exercise changed');
  expect(await running).toBe(1);
  expect(out.at(-1)).toBe('ERR Connection lost: the exercise changed');
});

it('mosquitto_pub -f sends a file from the exercise', async () => {
  const cli = createMqttCli(broker, (path) => (path === 'msg.json' ? '{"left": 1}' : undefined));
  const got: string[] = [];
  const c = broker.connect('probe');
  c.onMessage((m) => got.push(new TextDecoder().decode(m.payload)));
  c.subscribe('pacbot/wheel_vel');
  await cli.run('mosquitto_pub -t pacbot/wheel_vel -f msg.json', io, new AbortController().signal);
  expect(got).toEqual(['{"left": 1}']);
  expect(await cli.run('mosquitto_pub -t x -f nope.json', io, new AbortController().signal)).toBe(1);
  expect(out.at(-1)).toBe("ERR Error: can't read nope.json: it is not a file of this exercise.");
});

it('explains mistakes the way mosquitto does', async () => {
  const cli = createMqttCli(broker);
  const s = new AbortController().signal;
  expect(await cli.run('mosquitto_pub -t x', io, s)).toBe(1);
  expect(out.slice(-2)).toEqual(['ERR Error: Both topic and message must be supplied.', `ERR ${MQTT_HELP.split('\n')[2].trim()}`]);
  expect(await cli.run('mosquitto_sub', io, s)).toBe(1);
  expect(out.slice(-2)).toEqual(['ERR Error: You must specify a topic to subscribe to.', `ERR ${MQTT_HELP.split('\n')[1].trim()}`]);
  expect(await cli.run('mosquitto_sub -t a -x', io, s)).toBe(1);
  expect(out.at(-2)).toBe("ERR Error: Unknown option '-x'.");
  expect(await cli.run('mosquitto_pub -t "a/+" -m x', io, s)).toBe(1);
  expect(out.at(-1)).toMatch(/^ERR Error: Invalid topic "a\/\+"/);
  expect(await cli.run('mosquitto_sub -t a -C zero', io, s)).toBe(1);
  expect(out.at(-1)).toBe('ERR Error: -C needs a number of messages.');
});

it('completes flags and known topics', () => {
  broker.connect('sim').publish('pacbot/sensors', 'x');
  broker.connect('sim2').publish('pacbot/wheel_vel', 'y');
  const cli = createMqttCli(broker);
  expect(cli.complete('mosquitto_sub -t pacbot/s')).toEqual({ line: 'mosquitto_sub -t pacbot/sensors ', options: [] });
  expect(cli.complete('mosquitto_sub -t pacbot/')).toEqual({ line: 'mosquitto_sub -t pacbot/', options: ['pacbot/sensors', 'pacbot/wheel_vel'] });
  expect(cli.complete('mosquitto_pub -').options).toEqual(expect.arrayContaining(['-t', '-m', '-n', '-r', '-f']));
});
