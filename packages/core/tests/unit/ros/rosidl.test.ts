import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { buildRegistry, parseMessage, writeInterfaces } from '../../../scripts/rosidl.mjs';
import { repoPath } from '../../helpers';

describe('parseMessage', () => {
  it('reads fields, arrays, bounded strings, defaults and constants', () => {
    const def = parseMessage([
      '# comment line',
      'int8 STATUS_OK = 4   # trailing comment',
      'string NAME="a # not a comment"',
      'std_msgs/Header header',
      'float64[] position',
      'uint8[16] uuid',
      'Range[<=1] range',
      'string<=8 short',
      'bool read_only false',
      'int32[] ids [1, 2, 3]',
      "string label 'hi there'",
    ].join('\n'), 'my_pkg', 'my_pkg/msg/Test.msg');
    expect(def.constants).toEqual([
      { name: 'STATUS_OK', type: 'int8', value: 4 },
      { name: 'NAME', type: 'string', value: 'a # not a comment' },
    ]);
    expect(def.fields).toEqual([
      { name: 'header', type: { base: 'std_msgs/msg/Header' } },
      { name: 'position', type: { base: 'float64', array: { kind: 'dynamic' } } },
      { name: 'uuid', type: { base: 'uint8', array: { kind: 'fixed', size: 16 } } },
      { name: 'range', type: { base: 'my_pkg/msg/Range', array: { kind: 'bounded', max: 1 } } },
      { name: 'short', type: { base: 'string', stringMax: 8 } },
      { name: 'read_only', type: { base: 'bool' }, default: false },
      { name: 'ids', type: { base: 'int32', array: { kind: 'dynamic' } }, default: [1, 2, 3] },
      { name: 'label', type: { base: 'string' }, default: 'hi there' },
    ]);
  });

  it('names the file and line of a bad line', () => {
    expect(() => parseMessage('float64 x\nfloat64 Bad', 'p', 'p/msg/M.msg')).toThrow('p/msg/M.msg:2');
  });
});

describe('buildRegistry on the vendored Lyrical packages', () => {
  const reg = buildRegistry(repoPath('vendor/ros-interfaces'));

  it('has the contract types', () => {
    expect(reg.messages['sensor_msgs/msg/JointState'].fields.map((f: { name: string }) => f.name))
      .toEqual(['header', 'name', 'position', 'velocity', 'effort']);
    expect(reg.services['std_srvs/srv/Trigger']).toMatchObject({
      request: 'std_srvs/srv/Trigger_Request', response: 'std_srvs/srv/Trigger_Response',
    });
    expect(reg.actions['control_msgs/action/ParallelGripperCommand']).toMatchObject({
      goal: 'control_msgs/action/ParallelGripperCommand_Goal',
      sendGoal: 'control_msgs/action/ParallelGripperCommand_SendGoal',
      getResult: 'control_msgs/action/ParallelGripperCommand_GetResult',
      feedbackMessage: 'control_msgs/action/ParallelGripperCommand_FeedbackMessage',
    });
    expect(reg.messages['control_msgs/action/ParallelGripperCommand_Goal'].fields)
      .toEqual([{ name: 'command', type: { base: 'sensor_msgs/msg/JointState' } }]);
  });

  it('adds the synthetic action wire types', () => {
    expect(reg.messages['control_msgs/action/FollowJointTrajectory_SendGoal_Request'].fields).toEqual([
      { name: 'goal_id', type: { base: 'unique_identifier_msgs/msg/UUID' } },
      { name: 'goal', type: { base: 'control_msgs/action/FollowJointTrajectory_Goal' } },
    ]);
    expect(reg.messages['control_msgs/action/FollowJointTrajectory_GetResult_Response'].fields.map((f: { name: string }) => f.name))
      .toEqual(['status', 'result']);
    expect(reg.services['control_msgs/action/FollowJointTrajectory_GetResult']).toBeDefined();
  });

  it('keeps constants and defaults', () => {
    expect(reg.messages['action_msgs/msg/GoalStatus'].constants)
      .toContainEqual({ name: 'STATUS_SUCCEEDED', type: 'int8', value: 4 });
    expect(reg.messages['rcl_interfaces/msg/ParameterDescriptor'].fields)
      .toContainEqual({ name: 'read_only', type: { base: 'bool' }, default: false });
    expect(reg.messages['unique_identifier_msgs/msg/UUID'].fields)
      .toEqual([{ name: 'uuid', type: { base: 'uint8', array: { kind: 'fixed', size: 16 } } }]);
  });

  it('keeps the original text for ros2 interface show', () => {
    expect(reg.services['std_srvs/srv/Trigger'].text).toContain('---');
    expect(reg.messages['std_msgs/msg/String'].text).toContain('string data');
  });

  it('writeInterfaces writes the same registry as JSON', () => {
    const out = mkdtempSync(join(tmpdir(), 'ifaces-'));
    writeInterfaces(repoPath('vendor/ros-interfaces'), out);
    const json = JSON.parse(readFileSync(join(out, 'interfaces.json'), 'utf8'));
    expect(Object.keys(json.actions)).toContain('example_interfaces/action/Fibonacci');
  });
});

it('rejects a reference to a package that is not vendored', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idl-'));
  mkdirSync(join(dir, 'p', 'msg'), { recursive: true });
  writeFileSync(join(dir, 'p', 'msg', 'M.msg'), 'other_pkg/Thing t\n');
  expect(() => buildRegistry(dir)).toThrow('p/msg/M.t: unknown type other_pkg/msg/Thing');
});
