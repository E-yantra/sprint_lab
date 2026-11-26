import { expect, it } from 'vitest';
import { formatLog } from '../../../src/ui/log-format';

it('formats ROS logs like the ROS console', () => {
  expect(formatLog({ stamp: { sec: 12, nanosec: 340000000 }, level: 30, name: 'arm_controller', msg: 'careful' }))
    .toEqual({ kind: 'warn', text: '[WARN] [12.340000000] [arm_controller]: careful' });
  expect(formatLog({ stamp: { sec: 0, nanosec: 5 }, level: 40, name: 'n', msg: 'x' })).toEqual({ kind: 'error', text: '[ERROR] [0.000000005] [n]: x' });
  expect(formatLog({ stamp: { sec: 1, nanosec: 0 }, level: 99, name: 'n', msg: 'odd' }).kind).toBe('info');
});
