import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  fullyQualifiedNode, isHidden, normalizeNamespace, resolveName, RosNameError, validateNodeName,
} from '../../../src/ros/names';
import { repoPath } from '../../helpers';

const cases = JSON.parse(readFileSync(repoPath('tests/fixtures/ros-names.json'), 'utf8')) as
  Array<{ name: string; ns: string; node: string; expect?: string; error?: boolean }>;

describe('resolveName (shared fixture)', () => {
  it.each(cases)('$name in $ns ($node)', (c) => {
    if (c.error) expect(() => resolveName(c.name, c.ns, c.node)).toThrow(RosNameError);
    else expect(resolveName(c.name, c.ns, c.node)).toBe(c.expect);
  });
});

it('validates node names and namespaces', () => {
  expect(() => validateNodeName('waver_1')).not.toThrow();
  expect(() => validateNodeName('my-node')).toThrow('Invalid node name "my-node"');
  expect(normalizeNamespace('')).toBe('/');
  expect(normalizeNamespace('robot/arm')).toBe('/robot/arm');
  expect(() => normalizeNamespace('/robot/')).toThrow('Invalid namespace');
  expect(fullyQualifiedNode('/', 'talker')).toBe('/talker');
  expect(fullyQualifiedNode('/robot', 'talker')).toBe('/robot/talker');
});

it('marks names with a token starting with _ as hidden', () => {
  expect(isHidden('/arm_controller/follow_joint_trajectory/_action/status')).toBe(true);
  expect(isHidden('/_ros2cli_1')).toBe(true);
  expect(isHidden('/joint_states')).toBe(false);
});
