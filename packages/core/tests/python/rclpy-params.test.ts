import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCli } from '../../src/ros/cli/index';
import { PyHarness } from './harness';

let py: PyHarness;
beforeAll(async () => {
  py = new PyHarness();
  await py.start();
}, 60_000);
afterAll(() => py.dispose());

async function ros2(line: string, ms = 5000, files: Record<string, string> = {}): Promise<string> {
  const out: string[] = [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  await createCli(py.graph, { readFile: (path) => files[path] })
    .run(line, { out: (l) => out.push(l), err: (l) => out.push(`ERR ${l}`) }, ctrl.signal);
  clearTimeout(timer);
  return out.join('\n');
}

it('declares, reads and sets typed parameters as rclpy does', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.exceptions import ParameterAlreadyDeclaredException, ParameterNotDeclaredException
from rclpy.parameter import Parameter
from rcl_interfaces.msg import ParameterDescriptor
rclpy.init()
node = rclpy.create_node('params')
p = node.declare_parameter('speed', 0.5)
print(p.name, p.type_, p.value, node.get_parameter('speed').value)
node.declare_parameters('arm', [('joints', ['a', 'b']), ('limit', 3)])
print(node.get_parameter('arm.joints').value, node.get_parameters_by_prefix('arm')['limit'].value)
print(node.set_parameters([Parameter('speed', value=1.5)])[0].successful, node.get_parameter('speed').value)
bad = node.set_parameters([Parameter('speed', value=2)])[0]
print(bad.successful, bad.reason)
node.declare_parameter('fixed', 'x', ParameterDescriptor(read_only=True))
print(node.set_parameters([Parameter('fixed', value='y')])[0].reason)
for action in (lambda: node.declare_parameter('speed', 1.0), lambda: node.get_parameter('nope')):
    try:
        action()
    except (ParameterAlreadyDeclaredException, ParameterNotDeclaredException) as e:
        print(type(e).__name__, e)
print(node.has_parameter('speed'), node.get_parameter_or('nope', Parameter('nope', value=7)).value)
`)).toEqual([
    'speed Type.DOUBLE 0.5 0.5',
    "['a', 'b'] 3",
    'True 1.5',
    'False Wrong parameter type, parameter {speed} is of type {double}, setting it to {integer} is not allowed.',
    'Trying to set a read-only parameter: fixed.',
    "ParameterAlreadyDeclaredException Parameter(s) already declared: ['speed']",
    'ParameterNotDeclaredException Invalid access to undeclared parameter(s): nope',
    'True 7',
  ]);
});

it('enforces descriptor ranges and steps, with rclpy\'s messages, when declaring and when setting', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.exceptions import InvalidParameterValueException
from rclpy.parameter import Parameter
from rcl_interfaces.msg import FloatingPointRange, IntegerRange, ParameterDescriptor
rclpy.init()
node = rclpy.create_node('ranges')
node.declare_parameter('count', 4, ParameterDescriptor(integer_range=[IntegerRange(from_value=0, to_value=10, step=2)]))
node.declare_parameter('gain', 0.5, ParameterDescriptor(floating_point_range=[FloatingPointRange(from_value=1.0, to_value=0.0, step=0.25)]))
for name, value in (('count', 10), ('count', 12), ('count', 3), ('gain', 1.0000001), ('gain', -0.5), ('gain', 0.3)):
    r = node.set_parameters([Parameter(name, value=value)])[0]
    print(r.successful, r.reason)
try:
    node.declare_parameter('speed', 20, ParameterDescriptor(integer_range=[IntegerRange(from_value=0, to_value=10)]))
except InvalidParameterValueException as e:
    print(type(e).__name__, e, node.has_parameter('speed'))
`)).toEqual([
    'True ',
    'False Parameter count out of range. Min: 0, Max: 10, value: 12',
    'False The parameter value for count is not a valid step. Min: 0, max: 10, value: 3, step: 2',
    'True ',
    'False Parameter gain out of range Min: 0.0, Max: 1.0, value: -0.5',
    'False The parameter value for gain is not close enough to a valid step. Min: 0.0, max: 1.0, value: 0.3, step: 0.25',
    'InvalidParameterValueException Invalid parameter value (20) for parameter. Reason: Parameter speed out of range. Min: 0, Max: 10, value: 20: speed False',
  ]);
});

it('runs set-parameter callbacks: they can reject, and post-set callbacks see the change', async () => {
  expect(await py.exec(`
import rclpy
from rcl_interfaces.msg import SetParametersResult
from rclpy.parameter import Parameter
rclpy.init()
node = rclpy.create_node('guarded')
node.declare_parameter('wave_hz', 0.5)

def check(params):
    for p in params:
        if p.name == 'wave_hz' and not 0.05 <= p.value <= 2.0:
            return SetParametersResult(successful=False, reason='wave_hz must be between 0.05 and 2.0')
    return SetParametersResult(successful=True)

node.add_on_set_parameters_callback(check)
node.add_post_set_parameters_callback(lambda params: print('changed', [(p.name, p.value) for p in params]))
print(node.set_parameters([Parameter('wave_hz', value=5.0)])[0].reason, node.get_parameter('wave_hz').value)
print(node.set_parameters([Parameter('wave_hz', value=1.0)])[0].successful)
`)).toEqual([
    'wave_hz must be between 0.05 and 2.0 0.5',
    "changed [('wave_hz', 1.0)]",
    'True',
  ]);
});

it('ros2 param list, get and set work against a spinning Python node', async () => {
  const running = py.run(`
import rclpy
from rcl_interfaces.msg import SetParametersResult
rclpy.init()
node = rclpy.create_node('param_waver')
node.declare_parameter('wave_hz', 0.5)
node.add_on_set_parameters_callback(lambda ps: SetParametersResult(
    successful=all(p.value <= 2.0 for p in ps if p.name == 'wave_hz'), reason='too fast'))
node.add_post_set_parameters_callback(lambda ps: node.get_logger().info(f'wave_hz is now {node.get_parameter("wave_hz").value}'))
print('ready')
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
`);
  await py.waitFor('ready');
  expect(await ros2('ros2 param list /param_waver')).toBe('  use_sim_time\n  wave_hz');
  expect(await ros2('ros2 param get /param_waver wave_hz')).toBe('Double value is: 0.5');
  expect(await ros2('ros2 param set /param_waver wave_hz 1.0')).toBe('Set parameter successful');
  await py.waitFor('wave_hz is now 1.0');
  expect(await ros2('ros2 param set /param_waver wave_hz 9.0')).toBe('Setting parameter failed: too fast');
  expect(await ros2('ros2 param set /param_waver wave_hz 1')).toMatch(/^Setting parameter failed: Wrong parameter type/);
  expect(await ros2('ros2 param get /param_waver use_sim_time')).toBe('Boolean value is: True');
  await py.stop(running);
});

it('ros2 param dump prints a node\'s parameters as a parameter file; ros2 param load sets them from one', async () => {
  const running = py.run(`
import rclpy
from rcl_interfaces.msg import ParameterDescriptor
rclpy.init()
node = rclpy.create_node('tuner')
node.declare_parameter('speed', 0.5)
node.declare_parameter('arm.joints', ['a', 'b'])
node.declare_parameter('arm.limit', 3)
node.declare_parameter('name', 'bot')
node.declare_parameter('fixed', True, ParameterDescriptor(read_only=True))
print('ready')
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
`);
  await py.waitFor('ready');
  expect(await ros2('ros2 param dump /tuner')).toBe([
    '/tuner:',
    '  ros__parameters:',
    '    arm:',
    '      joints:',
    '      - a',
    '      - b',
    '      limit: 3',
    '    fixed: true',
    '    name: bot',
    '    speed: 0.5',
    '    use_sim_time: true',
    '',
  ].join('\n'));
  const file = [
    '/tuner:',
    '  ros__parameters:',
    '    speed: 1.5',
    '    arm:',
    '      limit: 4',
    '    fixed: false',
    '/**:',
    '  ros__parameters:',
    '    name: wild',
  ].join('\n');
  expect(await ros2('ros2 param load /tuner params.yaml', 5000, { 'params.yaml': file })).toBe([
    'Set parameter name successful',
    'Set parameter speed successful',
    'Set parameter arm.limit successful',
    'ERR Set parameter fixed failed: Trying to set a read-only parameter: fixed.',
  ].join('\n'));
  expect(await ros2('ros2 param get /tuner arm.limit')).toBe('Integer value is: 4');
  expect(await ros2('ros2 param load --no-use-wildcard /tuner params.yaml', 5000, { 'params.yaml': file.replace('1.5', '2.5') }))
    .not.toContain('name');
  expect(await ros2('ros2 param get /tuner speed')).toBe('Double value is: 2.5');
  expect(await ros2('ros2 param load /tuner nope.yaml')).toBe("ERR [Errno 2] No such file or directory: 'nope.yaml'");
  expect(await ros2('ros2 param dump /nobody')).toBe('ERR Node not found');
  expect(await ros2('ros2 param load /nobody params.yaml', 5000, { 'params.yaml': file })).toBe('ERR Node not found');
  await py.stop(running);
}, 30_000);

it('use_sim_time is true by default; setting it false switches the clock to wall time', async () => {
  py.speed = 0;
  py.setTime(5);
  const out = await py.exec(`
import time
import rclpy
from rclpy.parameter import Parameter
rclpy.init()
node = rclpy.create_node('timekeeper')
print(node.get_parameter('use_sim_time').value, node.get_clock().now().nanoseconds)
node.set_parameters([Parameter('use_sim_time', value=False)])
print(abs(node.get_clock().now().nanoseconds / 1e9 - time.time()) < 1)
`);
  py.speed = 1;
  expect(out).toEqual(['True 5000000000', 'True']);
});

it('overrides replace declared defaults, and can declare parameters themselves', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.node import Node
from rclpy.parameter import Parameter
rclpy.init()
a = Node('a', parameter_overrides=[Parameter('speed', value=2.0)])
print(a.declare_parameter('speed', 1.0).value, a.declare_parameter('speed2', 1.0).value)
b = Node('b', parameter_overrides=[Parameter('gain', value=3)], automatically_declare_parameters_from_overrides=True)
print(b.has_parameter('gain'), b.get_parameter('gain').value)
c = Node('c', allow_undeclared_parameters=True)
print(c.get_parameter('anything').type_)
`)).toEqual(['2.0 1.0', 'True 3', 'Type.NOT_SET']);
});

it('a parameter declared without a value is uninitialized until set', async () => {
  expect(await py.exec(`
import rclpy
from rclpy.exceptions import ParameterUninitializedException
from rclpy.parameter import Parameter
rclpy.init()
node = rclpy.create_node('later')
node.declare_parameter('target', Parameter.Type.DOUBLE)
try:
    node.get_parameter('target')
except ParameterUninitializedException as e:
    print('uninitialized')
node.set_parameters([Parameter('target', value=0.25)])
print(node.get_parameter('target').value)
`)).toEqual(['uninitialized', '0.25']);
});

it('refuses the declarations Lyrical refuses: a bare name, a NOT_SET type, a None default without dynamic typing', async () => {
  expect(await py.exec(`
import rclpy
from rcl_interfaces.msg import ParameterDescriptor
from rclpy.parameter import Parameter
rclpy.init()
node = rclpy.create_node('strict')
for make in (lambda: node.declare_parameter('bare'),
             lambda: node.declare_parameter('t', Parameter.Type.NOT_SET),
             lambda: node.declare_parameter('n', None, ParameterDescriptor())):
    try:
        make()
        print('accepted')
    except (TypeError, ValueError) as e:
        print(type(e).__name__, str(e).splitlines()[0])
print(node.declare_parameter('dyn', None, ParameterDescriptor(dynamic_typing=True)).value)
`)).toEqual([
    "TypeError when declaring parameter named 'bare', declaring a parameter only providing its name is not allowed. You have to either:",
    'ValueError Cannot declare parameter {t} as statically typed of type NOT_SET',
    'ValueError Cannot declare a statically typed parameter with default value of type PARAMETER_NOT_SET',
    'None',
  ]);
});

