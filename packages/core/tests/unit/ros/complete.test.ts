import { describe, expect, it } from 'vitest';
import { complete, completionSources, type CompletionSources } from '../../../src/ros/cli/complete';
import { Graph } from '../../../src/ros/graph';
import { testInterfaces } from '../../helpers';

const SRC: CompletionSources = {
  nodes: ['/arm_controller', '/gripper_controller'],
  topics: { '/clock': 'rosgraph_msgs/msg/Clock', '/joint_states': 'sensor_msgs/msg/JointState' },
  services: { '/sim/reset': 'std_srvs/srv/Trigger' },
  actions: { '/arm_controller/follow_joint_trajectory': 'control_msgs/action/FollowJointTrajectory' },
  types: { msg: ['std_msgs/msg/String', 'std_msgs/msg/Bool'], srv: ['std_srvs/srv/Trigger'], action: ['control_msgs/action/FollowJointTrajectory'] },
};
const c = (line: string) => complete(line, SRC);

describe('complete', () => {
  it('completes the command, group and verb', () => {
    expect(c('')).toEqual({ line: 'ros2 ', options: [] });
    expect(c('ros2 to')).toEqual({ line: 'ros2 topic ', options: [] });
    expect(c('ros2 topic ')).toEqual({ line: 'ros2 topic ', options: ['echo', 'hz', 'info', 'list', 'pub', 'type'] });
  });

  it('completes ROS names for the argument the command expects', () => {
    expect(c('ros2 topic echo /j')).toEqual({ line: 'ros2 topic echo /joint_states ', options: [] });
    expect(c('ros2 topic echo /')).toEqual({ line: 'ros2 topic echo /', options: ['/clock', '/joint_states'] });
    expect(c('ros2 node info /g')).toEqual({ line: 'ros2 node info /gripper_controller ', options: [] });
    expect(c('ros2 param get /a')).toEqual({ line: 'ros2 param get /arm_controller ', options: [] });
    expect(c('ros2 action send_goal /arm')).toEqual({ line: 'ros2 action send_goal /arm_controller/follow_joint_trajectory ', options: [] });
  });

  it("offers the endpoint's own type first, else every type", () => {
    expect(c('ros2 service call /sim/reset ')).toEqual({ line: 'ros2 service call /sim/reset std_srvs/srv/Trigger ', options: [] });
    expect(c('ros2 topic pub /new std_msgs/msg/')).toEqual({ line: 'ros2 topic pub /new std_msgs/msg/', options: ['std_msgs/msg/Bool', 'std_msgs/msg/String'] });
    expect(c('ros2 interface show std_srvs/')).toEqual({ line: 'ros2 interface show std_srvs/srv/Trigger ', options: [] });
  });

  it('completes flags and skips them when counting arguments', () => {
    expect(c('ros2 topic echo /clock --o')).toEqual({ line: 'ros2 topic echo /clock --once ', options: [] });
    expect(c('ros2 topic pub -r 5 /c')).toEqual({ line: 'ros2 topic pub -r 5 /clock ', options: [] });
  });

  it('leaves lines it cannot help with alone', () => {
    expect(c('ls -')).toEqual({ line: 'ls -', options: [] });
    expect(c('ros2 bag ')).toEqual({ line: 'ros2 bag ', options: [] });
    expect(c('ros2 topic echo /clock ')).toEqual({ line: 'ros2 topic echo /clock ', options: [] });
  });
});

it('collects names and types from the graph, hiding internal ones', () => {
  const g = new Graph(testInterfaces());
  const n = g.addNode('talker', '/', 'test');
  g.addNode('_ros2cli', '/', 'cli');
  g.createPublisher(n, '/chatter', 'std_msgs/msg/String');
  g.createService(n, '/x/_action/send_goal', 'control_msgs/action/FollowJointTrajectory_SendGoal', () => ({}));
  const src = completionSources(g);
  expect(src.nodes).toEqual(['/talker']);
  expect(src.topics).toEqual({ '/chatter': 'std_msgs/msg/String', '/rosout': 'rcl_interfaces/msg/Log' });
  expect(src.services).toEqual({});
  expect(src.actions).toEqual({ '/x': 'control_msgs/action/FollowJointTrajectory' });
  expect(src.types.srv).toContain('std_srvs/srv/Trigger');
});
