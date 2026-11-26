/**
 * The ros2 commands the LeRobot exercises quote, run against their starters and scene: what the
 * exercise text says they print is what they print.
 */
import { beforeAll, expect, it } from 'vitest';
import { loadMujocoOnce, type MainModule } from '@simlab/core/src/engine/mujoco';
import { loadExerciseFromUrl } from '@simlab/core/src/exercise/loader';
import { createCli } from '@simlab/core/src/ros/cli/index';
import type { Graph } from '@simlab/core/src/ros/graph';
import { publicFetch, TEST_ORIGIN } from '@simlab/core/tests/helpers';
import { runStarter, simHarness } from '@simlab/core/tests/python/harness';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

/** Run one ros2 line; stdout lines, and stderr lines marked ERR. */
async function ros2(graph: Graph, line: string, files: Record<string, string> = {}, ms = 5000): Promise<string[]> {
  const out: string[] = [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  await createCli(graph, { readFile: (path) => files[path] })
    .run(line, { out: (l) => out.push(l), err: (l) => out.push(`ERR ${l}`) }, ctrl.signal);
  clearTimeout(timer);
  return out;
}

async function exerciseFiles(id: string): Promise<Record<string, string>> {
  const loaded = await loadExerciseFromUrl(`${TEST_ORIGIN}exercises/${id}/`, publicFetch);
  return Object.fromEntries([...loaded.files].map(([path, bytes]) => [path, new TextDecoder().decode(bytes)]));
}

it('03 Where Is My Hand?: --field picks the block\'s position and the joint angles; PoseStamped shows its parts', async () => {
  await runStarter(mj, 'lerobot-so101/03-where-is-my-hand', 2, ({ result }) => expect(result.error).toBeUndefined(), async (py) => {
    const position = await ros2(py.graph, 'ros2 topic echo /sim/red_cube/pose --once --field pose.position');
    expect(position).toHaveLength(4);
    expect(position.slice(0, 3).map((l) => l.split(':')[0])).toEqual(['x', 'y', 'z']);
    expect(Number(position[0].split(': ')[1])).toBeCloseTo(0.23, 1);
    expect(Number(position[1].split(': ')[1])).toBeCloseTo(-0.12, 1);
    expect(position[3]).toBe('---');
    expect((await ros2(py.graph, 'ros2 topic echo /joint_states --once --field position'))[0]).toMatch(/^array\('d', \[.+\]\)$/);
    const show = await ros2(py.graph, 'ros2 interface show geometry_msgs/msg/PoseStamped');
    expect(show).toEqual(expect.arrayContaining(['std_msgs/Header header', 'Pose pose', '\tPoint position', '\t\tfloat64 x']));
  });
}, 90_000);

it('05 The Chatterbox: JointTrajectory shows its points\' float64 positions and Duration time_from_start', async () => {
  const h = await simHarness(mj, 'lerobot-so101/05-the-chatterbox');
  try {
    expect(await ros2(h.py.graph, 'ros2 interface show trajectory_msgs/msg/JointTrajectory')).toEqual(expect.arrayContaining([
      'JointTrajectoryPoint[] points', '\tfloat64[] positions', '\tbuiltin_interfaces/Duration time_from_start',
      '\t\tint32 sec', '\t\tuint32 nanosec',
    ]));
  } finally {
    h.dispose();
  }
});

it('07 Ask the Bot: std_srvs lists Empty, SetBool and Trigger; the gripper stretch goal works as described', async () => {
  const h = await simHarness(mj, 'lerobot-so101/07-ask-the-bot');
  try {
    const { py, sim } = h;
    expect(await ros2(py.graph, 'ros2 interface package std_srvs')).toEqual(['std_srvs/srv/Empty', 'std_srvs/srv/SetBool', 'std_srvs/srv/Trigger']);
    const setBool = (await ros2(py.graph, 'ros2 interface show std_srvs/srv/SetBool')).map((l) => l.split('#')[0].trim());
    expect(setBool).toEqual(expect.arrayContaining(['bool data', '---', 'bool success', 'string message']));
    // A solution to the stretch goal, as the text describes it.
    await py.start();
    const running = py.run(`
import rclpy
from rclpy.action import ActionClient
from rclpy.node import Node
from control_msgs.action import ParallelGripperCommand
from std_srvs.srv import SetBool


class Gripper(Node):
    def __init__(self):
        super().__init__('gripper_service')
        self.client = ActionClient(self, ParallelGripperCommand, '/gripper_controller/gripper_cmd')
        self.create_service(SetBool, 'gripper', self.on_request)

    def on_request(self, request, response):
        goal = ParallelGripperCommand.Goal()
        goal.command.name = ['gripper']
        goal.command.position = [1.0 if request.data else 0.0]
        self.client.send_goal_async(goal)
        response.success = True
        response.message = 'opening' if request.data else 'closing'
        return response


rclpy.init()
node = Gripper()
print('ready')
try:
    rclpy.spin(node)
except KeyboardInterrupt:
    pass
`);
    await py.waitFor('ready');
    const before = sim.getJoints().gripper;
    const call = await ros2(py.graph, 'ros2 service call /gripper std_srvs/srv/SetBool "{data: true}"');
    expect(call).toContain("std_srvs.srv.SetBool_Response(success=True, message='opening')");
    await py.waitFor(() => sim.getJoints().gripper > before + 0.5, 20_000);
    await py.stop(running);
  } finally {
    h.dispose();
  }
}, 90_000);

it('08 Bedtime Cleanup: the descriptor refuses amplitude 2.0; dump prints the tuning; tuned.yaml loads', async () => {
  const files = await exerciseFiles('lerobot-so101/08-bedtime-cleanup');
  await runStarter(mj, 'lerobot-so101/08-bedtime-cleanup', 2, ({ result }) => expect(result.error).toBeUndefined(), async (py) => {
    // The node joins the graph a moment before its parameter services do.
    await py.waitFor(() => py.graph.services().some((s) => s.name === '/param_waver/set_parameters' && s.servers.length > 0), 20_000);
    const g = py.graph;
    expect(await ros2(g, 'ros2 param set /param_waver amplitude 0.3')).toEqual(['Set parameter successful']);
    expect(await ros2(g, 'ros2 param set /param_waver amplitude 2.0'))
      .toEqual(['Setting parameter failed: Parameter amplitude out of range Min: 0.0, Max: 1.2, value: 2.0']);
    expect(await ros2(g, 'ros2 param set /param_waver wave_hz 5.0')).toEqual(['Setting parameter failed: wave_hz must be between 0.05 and 2.0']);
    expect(await ros2(g, 'ros2 param dump /param_waver')).toEqual([
      '/param_waver:', '  ros__parameters:', '    amplitude: 0.3', '    use_sim_time: true', '    wave_hz: 0.5', '',
    ]);
    expect(await ros2(g, 'ros2 param load /param_waver tuned.yaml', files))
      .toEqual(['Set parameter wave_hz successful', 'Set parameter amplitude successful']);
    expect(await ros2(g, 'ros2 param get /param_waver wave_hz')).toEqual(['Double value is: 1.0']);
  });
}, 90_000);
