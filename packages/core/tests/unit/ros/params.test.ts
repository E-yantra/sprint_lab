import { beforeEach, expect, it } from 'vitest';
import { Graph, type GraphNode, type ServiceClient } from '../../../src/ros/graph';
import { decodeParam, encodeParam, ParameterHost, ParamType } from '../../../src/ros/params';
import { testInterfaces } from '../../helpers';

let g: Graph;
let host: ParameterHost;
let cli: GraphNode;
const client = (srv: string, type: string): ServiceClient => g.createClient(cli, `/arm_controller/${srv}`, `rcl_interfaces/srv/${type}`);

beforeEach(() => {
  g = new Graph(testInterfaces());
  host = new ParameterHost(g, g.addNode('arm_controller', '/', 'sim'));
  host.declare('action_monitor_rate', 20.0, { readOnly: true });
  host.declare('constraints.goal_time', 10.0);
  host.declare('constraints.shoulder_pan.goal', 0.0);
  host.declare('joints', ['a', 'b'], { readOnly: true });
  host.declare('count', 3, { integer: true });
  cli = g.addNode('_cli', '/', 'cli');
});

it('encodes and decodes every parameter type', () => {
  expect(encodeParam(true, ParamType.BOOL)).toEqual({ type: 1, bool_value: true });
  expect(encodeParam(2.5, ParamType.DOUBLE)).toEqual({ type: 3, double_value: 2.5 });
  expect(decodeParam({ type: 9, string_array_value: ['x'] })).toEqual(['x']);
  expect(decodeParam({ type: 0 })).toBeUndefined();
});

it('lists parameters, optionally under a prefix', async () => {
  const res = await client('list_parameters', 'ListParameters').call({});
  expect((res.result as { names: string[] }).names).toEqual([
    'action_monitor_rate', 'constraints.goal_time', 'constraints.shoulder_pan.goal', 'count', 'joints',
  ]);
  const pre = await client('list_parameters', 'ListParameters').call({ prefixes: ['constraints'] });
  expect((pre.result as { names: string[] }).names).toEqual(['constraints.goal_time', 'constraints.shoulder_pan.goal']);
});

it('gets values, types and descriptors', async () => {
  const got = await client('get_parameters', 'GetParameters').call({ names: ['count', 'missing'] });
  expect(got.values).toMatchObject([{ type: 2, integer_value: 3 }, { type: 0 }]);
  const types = await client('get_parameter_types', 'GetParameterTypes').call({ names: ['joints'] });
  expect(types.types).toEqual([9]);
  const desc = await client('describe_parameters', 'DescribeParameters').call({ names: ['action_monitor_rate'] });
  expect(desc.descriptors).toMatchObject([{ name: 'action_monitor_rate', type: 3, read_only: true }]);
});

it('sets values with real ROS rules and notifies listeners', async () => {
  const changes: unknown[] = [];
  host.onChange((name, value) => changes.push([name, value]));
  const set = (name: string, value: Record<string, unknown>) =>
    client('set_parameters', 'SetParameters').call({ parameters: [{ name, value }] }).then((r) => (r.results as unknown[])[0]);
  await expect(set('constraints.goal_time', { type: 3, double_value: 2 })).resolves.toEqual({ successful: true, reason: '' });
  expect(host.get('constraints.goal_time')).toBe(2);
  expect(changes).toEqual([['constraints.goal_time', 2]]);
  await expect(set('action_monitor_rate', { type: 3, double_value: 5 })).resolves.toEqual({
    successful: false, reason: 'Trying to set a read-only parameter: action_monitor_rate.',
  });
  await expect(set('constraints.goal_time', { type: 2, integer_value: 5 })).resolves.toEqual({
    successful: false,
    reason: 'Wrong parameter type, parameter {constraints.goal_time} is of type {double}, setting it to {integer} is not allowed.',
  });
  await expect(set('nope', { type: 1, bool_value: true })).resolves.toEqual({
    successful: false, reason: "Parameter 'nope' is not declared.",
  });
});

it('removes its services on destroy', () => {
  host.destroy();
  expect(g.services().filter((s) => s.name.startsWith('/arm_controller/'))).toEqual([]);
});
