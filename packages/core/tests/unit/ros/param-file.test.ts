import { describe, expect, it } from 'vitest';
import { parseParamValue } from '../../../src/ros/cli/commands';
import { dumpParameterFile, ParamFileError, parametersFromFile } from '../../../src/ros/param-file';
import { ParamType } from '../../../src/ros/params';

const load = (text: string, node: string, wildcard = true) =>
  parametersFromFile(text, node, wildcard, parseParamValue).map((p) => [p.name, p.value]);

describe('parametersFromFile, as rclpy chooses and types them', () => {
  it('a namespaced node: /ns/node, /ns: node:, /* and /**/node, wildcards only when asked', () => {
    const file = [
      '/**/arm:', '  ros__parameters:', '    a: 1',
      '/*:', '  arm:', '    ros__parameters:', '      b: 2',
      '/robot:', '  arm:', '    ros__parameters:', '      c: 3',
      '/robot/arm:', '  ros__parameters:', '    d: 4',
      '/other:', '  ros__parameters:', '    e: 5',
    ].join('\n');
    expect(load(file, '/robot/arm').map(([n]) => n)).toEqual(['b', 'a', 'c', 'd']);
    expect(load(file, '/robot/arm', false).map(([n]) => n)).toEqual(['c', 'd']);
  });

  it('a later section replaces a whole key, keeping its place, as dict.update does', () => {
    const file = ['/**:', '  ros__parameters:', '    arm: {x: 1, y: 2}', '    z: 0', 'node:', '  ros__parameters:', '    arm: {y: 5}'].join('\n');
    expect(load(file, '/node').map(([n]) => n)).toEqual(['arm.y', 'z']);
  });

  it('types values as get_parameter_value(str(value)) does', () => {
    const file = ['n:', '  ros__parameters:', '    i: 3', '    f: 1.0', '    s: "5"', '    t: "true"',
      '    ints: [1, 2]', '    mixed: [1, 2.5]', '    names: [a, b]', '    empty: []'].join('\n');
    expect(Object.fromEntries(load(file, '/n'))).toEqual({
      i: { type: ParamType.INTEGER, integer_value: 3 },
      f: { type: ParamType.DOUBLE, double_value: 1 },
      s: { type: ParamType.INTEGER, integer_value: 5 },
      t: { type: ParamType.BOOL, bool_value: true },
      ints: { type: ParamType.INTEGER_ARRAY, integer_array_value: [1, 2] },
      mixed: { type: ParamType.STRING, string_value: '[1, 2.5]' },
      names: { type: ParamType.STRING_ARRAY, string_array_value: ['a', 'b'] },
      empty: { type: ParamType.BOOL_ARRAY, bool_array_value: [] },
    });
  });

  it('refuses a node section without ros__parameters', () => {
    expect(() => load('/n:\n  speed: 1', '/n')).toThrow(new ParamFileError('YAML file is not a valid ROS parameter file for node /n'));
  });
});

describe('dumpParameterFile, as ros2 param dump prints it', () => {
  it('nests dotted names, sorts keys, and writes floats, strings and lists as PyYAML does', () => {
    expect(dumpParameterFile('/n', [
      ['tiny', { type: ParamType.DOUBLE, double_value: 1e-5 }],
      ['one', { type: ParamType.DOUBLE, double_value: 1 }],
      ['word', { type: ParamType.STRING, string_value: 'true' }],
      ['blank', { type: ParamType.STRING, string_value: '' }],
      ['a.list', { type: ParamType.DOUBLE_ARRAY, double_array_value: [0.5, 2] }],
      ['a.none', { type: ParamType.INTEGER_ARRAY, integer_array_value: [] }],
    ])).toEqual([
      '/n:', '  ros__parameters:',
      '    a:', '      list:', '      - 0.5', '      - 2.0', '      none: []',
      "    blank: ''", '    one: 1.0', '    tiny: 1.0e-05', "    word: 'true'",
      '',
    ]);
  });
});
