import { expect, it } from 'vitest';
import { ClockPublisher, fromRosTime, toRosTime } from '../../../src/ros/clock';
import { Graph } from '../../../src/ros/graph';
import { testInterfaces } from '../../helpers';

it('converts seconds to ROS time and back', () => {
  expect(toRosTime(0)).toEqual({ sec: 0, nanosec: 0 });
  expect(toRosTime(1.25)).toEqual({ sec: 1, nanosec: 250000000 });
  expect(toRosTime(2.9999999999)).toEqual({ sec: 3, nanosec: 0 });
  expect(fromRosTime({ sec: 4, nanosec: 500000000 })).toBe(4.5);
});

it('publishes /clock only when sim time changes, including backwards', () => {
  const g = new Graph(testInterfaces());
  const node = g.addNode('simulator', '/', 'sim');
  const got: unknown[] = [];
  g.createSubscription(node, '/clock', 'rosgraph_msgs/Clock', (m) => got.push(m.clock));
  let t = 0;
  const clock = new ClockPublisher(g, node, () => t);
  clock.tick();
  clock.tick();
  t = 0.5;
  clock.tick();
  t = 0;
  clock.tick();
  expect(got).toEqual([{ sec: 0, nanosec: 0 }, { sec: 0, nanosec: 500000000 }, { sec: 0, nanosec: 0 }]);
});
