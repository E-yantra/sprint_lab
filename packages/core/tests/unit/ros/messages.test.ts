import { describe, expect, it } from 'vitest';
import { MessageError, pyFloat } from '../../../src/ros/messages';
import { testInterfaces } from '../../helpers';

const ifc = testInterfaces();

describe('resolve', () => {
  it('expands shorthand and accepts full names', () => {
    expect(ifc.resolve('std_msgs/String', 'msg')).toBe('std_msgs/msg/String');
    expect(ifc.resolve('std_srvs/srv/Trigger', 'srv')).toBe('std_srvs/srv/Trigger');
    expect(ifc.resolve('control_msgs/FollowJointTrajectory', 'action')).toBe('control_msgs/action/FollowJointTrajectory');
  });

  it('suggests the right name for a wrong package or case', () => {
    expect(() => ifc.resolve('std_msgs/JointState', 'msg'))
      .toThrow('Unknown message type "std_msgs/JointState" (did you mean sensor_msgs/msg/JointState?)');
    expect(() => ifc.resolve('nope/Thing', 'srv')).toThrow(MessageError);
  });
});

describe('defaults', () => {
  it('fills nested messages, fixed arrays and declared defaults', () => {
    expect(ifc.defaults('sensor_msgs/msg/JointState')).toEqual({
      header: { stamp: { sec: 0, nanosec: 0 }, frame_id: '' },
      name: [], position: [], velocity: [], effort: [],
    });
    expect(ifc.defaults('unique_identifier_msgs/msg/UUID').uuid).toHaveLength(16);
    expect(ifc.defaults('rcl_interfaces/msg/ParameterDescriptor')).toMatchObject({ read_only: false, dynamic_typing: false });
  });
});

describe('fill', () => {
  it('completes a partial message', () => {
    expect(ifc.fill('std_srvs/srv/SetBool_Request', { data: true })).toEqual({ data: true });
    expect(ifc.fill('geometry_msgs/msg/Point', { x: 1 })).toEqual({ x: 1, y: 0, z: 0 });
  });

  it('names the unknown field and lists the valid ones', () => {
    expect(() => ifc.fill('geometry_msgs/msg/Point', { w: 1 }))
      .toThrow('w: geometry_msgs/msg/Point has no field "w" (fields: x, y, z)');
  });

  it('rejects wrong types with the field path', () => {
    expect(() => ifc.fill('std_msgs/msg/String', { data: 5 })).toThrow('data: expected text, got the number 5');
    expect(() => ifc.fill('sensor_msgs/msg/JointState', { position: [0, 'a'] }))
      .toThrow('position[1]: expected a number, got the text "a"');
    expect(() => ifc.fill('std_msgs/msg/UInt8', { data: 300 })).toThrow('data: 300 is out of range for uint8 (0..255)');
    expect(() => ifc.fill('std_msgs/msg/Int32', { data: 1.5 })).toThrow('data: expected a whole number (int32), got 1.5');
    expect(() => ifc.fill('unique_identifier_msgs/msg/UUID', { uuid: [1, 2] })).toThrow('uuid: expected exactly 16 items, got 2');
  });
});

describe('printing', () => {
  const state = ifc.fill('sensor_msgs/msg/JointState', {
    header: { stamp: { sec: 3, nanosec: 500 }, frame_id: '' },
    name: ['shoulder_pan', 'gripper'],
    position: [0, 1.5],
  });

  it('prints YAML like ros2 topic echo', () => {
    expect(ifc.toYaml('sensor_msgs/msg/JointState', state)).toBe([
      'header:',
      '  stamp:',
      '    sec: 3',
      '    nanosec: 500',
      "  frame_id: ''",
      'name:',
      '- shoulder_pan',
      '- gripper',
      'position:',
      '- 0.0',
      '- 1.5',
      'velocity: []',
      'effort: []',
    ].join('\n'));
  });

  it('prints arrays of messages with "- " on the first field', () => {
    const traj = ifc.fill('trajectory_msgs/msg/JointTrajectory', { points: [{ positions: [0.5] }] });
    expect(ifc.toYaml('trajectory_msgs/msg/JointTrajectory', traj)).toContain([
      'points:',
      '- positions:',
      '  - 0.5',
      '  velocities: []',
    ].join('\n'));
  });

  it('prints {} for an empty message and quotes strings that need it', () => {
    expect(ifc.toYaml('std_msgs/msg/Empty', {})).toBe('{}');
    expect(ifc.toYaml('std_msgs/msg/String', { data: 'Simulation reset' })).toBe('data: Simulation reset');
    expect(ifc.toYaml('std_msgs/msg/String', { data: 'true' })).toBe("data: 'true'");
    expect(ifc.toYaml('std_msgs/msg/String', { data: "it's: here" })).toBe("data: 'it''s: here'");
  });

  it('prints Python reprs like the ros2 CLI', () => {
    expect(ifc.toPython('std_srvs/srv/Trigger_Response', { success: true, message: 'ok' }))
      .toBe("std_srvs.srv.Trigger_Response(success=True, message='ok')");
    expect(ifc.toPython('geometry_msgs/msg/Point', { x: 1, y: 0.5, z: 0 }))
      .toBe('geometry_msgs.msg.Point(x=1.0, y=0.5, z=0.0)');
    expect(ifc.toPython('std_srvs/srv/Trigger_Request', {})).toBe('std_srvs.srv.Trigger_Request()');
  });

  it('pyFloat writes floats as Python\'s repr does, switching to an exponent below 1e-4 and from 1e16', () => {
    expect([1e-5, 1.5e-5, 0.0001, 1e16, 1.5e16, 123456789012345.6, 1e-7, -2.5e-6, -0, 1e300, 1, 0.5].map(pyFloat)).toEqual([
      '1e-05', '1.5e-05', '0.0001', '1e+16', '1.5e+16', '123456789012345.6', '1e-07', '-2.5e-06', '-0.0', '1e+300', '1.0', '0.5',
    ]);
  });

  it('shows definitions for messages, services and actions', () => {
    expect(ifc.showLines('std_srvs/srv/Trigger')).toContain('---');
    expect(ifc.showLines('std_msgs/msg/String')).toContain('string data');
    expect(ifc.showLines('example_interfaces/action/Fibonacci')).toContain('int32 order');
  });
});
