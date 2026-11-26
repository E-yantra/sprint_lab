import { expect, it } from 'vitest';
import { ActionClient, ActionServer, CancelCode, GoalStatus, type ActionServerHandlers, type ServerGoal } from '../../../src/ros/actions';
import { Graph } from '../../../src/ros/graph';
import { testInterfaces } from '../../helpers';

const FIB = 'example_interfaces/action/Fibonacci';
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(handlers: Partial<ActionServerHandlers> = {}) {
  const g = new Graph(testInterfaces());
  const accepted: ServerGoal[] = [];
  const server = new ActionServer(g, g.addNode('fib_server', '/', 'sim'), '/fibonacci', FIB, {
    accepted: (h) => accepted.push(h), ...handlers,
  });
  const client = new ActionClient(g, g.addNode('_client', '/', 'cli'), '/fibonacci', 'example_interfaces/Fibonacci');
  return { g, server, client, accepted };
}

it('runs a goal: accept, feedback, result and status updates', async () => {
  const { g, client, accepted } = setup();
  const statuses: number[][] = [];
  g.createSubscription(g.addNode('watch', '/', 'test'), '/fibonacci/_action/status', 'action_msgs/msg/GoalStatusArray',
    (m) => statuses.push((m.status_list as Array<{ status: number }>).map((s) => s.status)));
  expect(client.isServerReady()).toBe(true);
  const feedback: unknown[] = [];
  const goal = await client.sendGoal({ order: 3 }, (fb) => feedback.push(fb.sequence));
  expect(goal.accepted).toBe(true);
  await flush();
  const h = accepted[0];
  expect(h.goal).toEqual({ order: 3 });
  h.execute();
  h.publishFeedback({ sequence: [0, 1] });
  h.succeed({ sequence: [0, 1, 1] });
  await expect(goal.result()).resolves.toEqual({ status: GoalStatus.SUCCEEDED, result: { sequence: [0, 1, 1] } });
  expect(feedback).toEqual([[0, 1]]);
  expect(statuses).toEqual([[1], [2], [4]]);
});

it('lets the server reject goals', async () => {
  const { client } = setup({ goal: (g) => (g.order as number) < 10 });
  expect((await client.sendGoal({ order: 50 })).accepted).toBe(false);
  expect((await client.sendGoal({ order: 5 })).accepted).toBe(true);
});

it('cancels on request and reports a goal that already ended', async () => {
  const { client, accepted } = setup();
  const goal = await client.sendGoal({ order: 3 });
  await flush();
  const res = await goal.cancel();
  expect(res.return_code).toBe(CancelCode.NONE);
  expect(res.goals_canceling).toHaveLength(1);
  expect(accepted[0].cancelRequested).toBe(true);
  expect(accepted[0].status).toBe(GoalStatus.CANCELING);
  accepted[0].canceled({ sequence: [] });
  await expect(goal.result()).resolves.toMatchObject({ status: GoalStatus.CANCELED });
  expect((await goal.cancel()).return_code).toBe(CancelCode.GOAL_TERMINATED);
});

it('refuses cancel when the server says no, and for unknown goals', async () => {
  const { g, client } = setup({ cancel: () => false });
  const goal = await client.sendGoal({ order: 1 });
  await flush();
  expect((await goal.cancel()).return_code).toBe(CancelCode.REJECTED);
  const raw = g.createClient(g.addNode('raw', '/', 'test'), '/fibonacci/_action/cancel_goal', 'action_msgs/srv/CancelGoal');
  const unknown = await raw.call({ goal_info: { goal_id: { uuid: Array(16).fill(7) } } });
  expect(unknown.return_code).toBe(CancelCode.UNKNOWN_GOAL_ID);
});

it('answers get_result for finished and unknown goals', async () => {
  const { g, client, accepted } = setup();
  const goal = await client.sendGoal({ order: 2 });
  await flush();
  accepted[0].abort({ sequence: [9] });
  accepted[0].succeed({ sequence: [1] }); // ignored: the goal already ended
  await expect(goal.result()).resolves.toEqual({ status: GoalStatus.ABORTED, result: { sequence: [9] } });
  const raw = g.createClient(g.addNode('raw', '/', 'test'), '/fibonacci/_action/get_result', 'example_interfaces/action/Fibonacci_GetResult');
  await expect(raw.call({ goal_id: { uuid: Array(16).fill(1) } }))
    .resolves.toEqual({ status: GoalStatus.UNKNOWN, result: { sequence: [] } });
});

it('aborts waiting goals when the server is destroyed, so clients never hang', async () => {
  const { server, client } = setup();
  const goal = await client.sendGoal({ order: 2 });
  await flush();
  const result = goal.result();
  server.destroy();
  await expect(result).resolves.toMatchObject({ status: GoalStatus.ABORTED });
  expect(client.isServerReady()).toBe(false);
});
