import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMujocoOnce, type MainModule } from '../../../src/engine/mujoco';
import type { Sim } from '../../../src/engine/sim';
import { parseParamValue, runParsed } from '../../../src/ros/cli/commands';
import { createCli } from '../../../src/ros/cli/index';
import { parseCommand, type Parsed } from '../../../src/ros/cli/parse';
import { controllerLayout } from '../../../src/ros/config';
import { Graph } from '../../../src/ros/graph';
import { attachSimRos, type SimRos } from '../../../src/ros/sim-ros';
import { FRAME, openExercise, testInterfaces } from '../../helpers';

// Compile the SO-101 once for this file; each test gets its own copy of the model.
vi.mock('../../../src/engine/mujoco', async (real) => (await import('../../compile-once')).compileOnce(await real()));

let mj: MainModule;
let sim: Sim;
let g: Graph;
let ros: SimRos;
let resets = 0;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});
beforeEach(async () => {
  sim = await openExercise(mj, 'lerobot-so101/02-helping-hand');
  g = new Graph(testInterfaces());
  resets = 0;
  ros = attachSimRos(g, sim, controllerLayout(sim), {
    reset: () => {
      resets += 1;
      sim.reset();
      ros.abortAll('Simulation was reset');
    },
  });
});
afterEach(() => {
  // Each SO-101 scene holds its meshes in MuJoCo's wasm memory; free it.
  ros.dispose();
  sim.dispose();
});

/**
 * Run a command line while the simulation keeps running; press Ctrl-C (abort)
 * after `seconds` of sim time, and keep the sim running up to 2 s more so the
 * command can finish (e.g. a canceled goal needs the controller to react).
 */
async function run(line: string, seconds = 3): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const ctrl = new AbortController();
  const cli = createCli(g, { wallNow: () => sim.time });
  let done = false;
  const pending = cli.run(line, { out: (l) => out.push(l), err: (l) => err.push(l) }, ctrl.signal).finally(() => { done = true; });
  for (let t = 0; t < seconds + 2 && !done; t += FRAME) {
    if (t >= seconds) ctrl.abort();
    await new Promise((r) => setTimeout(r, 0));
    sim.advance(FRAME, Infinity);
    ros.tick();
  }
  ctrl.abort();
  return { code: await pending, out, err };
}

describe('node', () => {
  it("lists nodes (hiding the terminal's own node)", async () => {
    expect((await run('ros2 node list')).out).toEqual(['/arm_controller', '/gripper_controller', '/joint_state_broadcaster', '/simulator']);
  });

  it("shows a node's endpoints like ros2 node info", async () => {
    const { out } = await run('ros2 node info /arm_controller');
    expect(out[0]).toBe('/arm_controller');
    expect(out).toContain('  Subscribers:');
    expect(out).toContain('    /arm_controller/joint_trajectory: trajectory_msgs/msg/JointTrajectory');
    expect(out).toContain('    /rosout: rcl_interfaces/msg/Log');
    expect(out).toContain('    /arm_controller/follow_joint_trajectory: control_msgs/action/FollowJointTrajectory');
    expect(out.join('\n')).not.toContain('_action');
    expect((await run('ros2 node info /nope')).err).toEqual(["Unable to find node '/nope'"]);
  });
});

describe('topic', () => {
  it('lists visible topics, with types on -t', async () => {
    const { out } = await run('ros2 topic list -t');
    expect(out).toContain('/joint_states [sensor_msgs/msg/JointState]');
    expect(out).toContain('/sim/red_cube/pose [geometry_msgs/msg/PoseStamped]');
    expect(out.join('\n')).not.toContain('_action');
  });

  it('echoes one message as YAML', async () => {
    const { code, out } = await run('ros2 topic echo /joint_states --once');
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('name:\n- shoulder_pan');
    expect(out.at(-1)).toBe('---');
    expect(out.filter((l) => l === '---')).toHaveLength(1);
  });

  it('echo keeps printing until stopped', async () => {
    const { out } = await run('ros2 topic echo /clock', 0.2);
    expect(out.filter((l) => l === '---').length).toBeGreaterThan(5);
  });

  it('topic echo matches the publishers\' QoS, as ros2cli does: best effort, and their latched messages', async () => {
    const pub = g.createPublisher(g.addNode('latcher', '/', 'test'), '/latched', 'std_msgs/msg/String',
      { history: 'keep_last', depth: 1, reliability: 'best_effort', durability: 'transient_local' });
    pub.publish({ data: 'kept' });
    const { code, out } = await run('ros2 topic echo /latched --once', 1);
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('data: kept');
  });

  describe('topic echo --field', () => {
    const LATCHED = { history: 'keep_last', depth: 1, reliability: 'reliable', durability: 'transient_local' } as const;
    let publishers = 0;
    function latched(topic: string, type: string, msg: Record<string, unknown>): void {
      publishers += 1;
      g.createPublisher(g.addNode(`fields${publishers}`, '/', 'test'), topic, type, LATCHED).publish(msg);
    }
    const odom = { header: { frame_id: 'odom' }, child_frame_id: 'base', pose: { pose: { position: { x: 1, y: 2, z: 0 } } } };

    it('a sub-message prints as YAML, a value as Python prints it', async () => {
      latched('/odom', 'nav_msgs/msg/Odometry', odom);
      expect((await run('ros2 topic echo /odom --once --field pose.pose.position', 1)).out).toEqual(['x: 1.0', 'y: 2.0', 'z: 0.0', '---']);
      expect((await run('ros2 topic echo /odom --once --field header.frame_id', 1)).out).toEqual(['odom', '---']);
      expect((await run('ros2 topic echo /odom --once --field pose.pose.position.x', 1)).out).toEqual(['1.0', '---']);
    });

    it('several fields, one --- after the last', async () => {
      latched('/odom', 'nav_msgs/msg/Odometry', odom);
      expect((await run('ros2 topic echo /odom --once --field child_frame_id --field pose.pose.position.y', 1)).out)
        .toEqual(['base', '2.0', '---']);
    });

    it('fixed arrays print as numpy does, sequences as array.array or a list, and .[n] picks an element', async () => {
      latched('/odom', 'nav_msgs/msg/Odometry', odom);
      expect((await run('ros2 topic echo /odom --once --field pose.covariance', 1)).out).toEqual([
        '[0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0.',
        ' 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0.]',
        '---',
      ]);
      latched('/js', 'sensor_msgs/msg/JointState', { name: ['a', 'b'], position: [0.5, 1] });
      expect((await run('ros2 topic echo /js --once --field position', 1)).out).toEqual(["array('d', [0.5, 1.0])", '---']);
      expect((await run('ros2 topic echo /js --once --field velocity', 1)).out).toEqual(["array('d')", '---']);
      expect((await run('ros2 topic echo /js --once --field name', 1)).out).toEqual(["['a', 'b']", '---']);
      expect((await run('ros2 topic echo /js --once --field position.[1]', 1)).out).toEqual(['1.0', '---']);
    });

    it('a wrong field ends echo with ros2cli\'s error', async () => {
      latched('/odom', 'nav_msgs/msg/Odometry', odom);
      latched('/js', 'sensor_msgs/msg/JointState', { name: ['a', 'b'] });
      const bad = await run('ros2 topic echo /odom --field pose.nope', 1);
      expect(bad.code).toBe(1);
      expect(bad.err).toEqual(["Invalid field 'pose.nope': 'PoseWithCovariance' object has no attribute 'nope'"]);
      expect((await run('ros2 topic echo /js --field name.[5]', 1)).err).toEqual(["Invalid field 'name.[5]': list index out of range"]);
      expect((await run('ros2 topic echo /js --field ..', 1)).err).toEqual(["Invalid field value '..'"]);
    });
  });

  it('reports a topic nobody publishes', async () => {
    expect((await run('ros2 topic echo /nothing')).err).toEqual([
      'WARNING: topic [/nothing] does not appear to be published yet',
      'Could not determine the type for the passed topic',
    ]);
  });

  it('shows info, verbose info and type', async () => {
    expect((await run('ros2 topic info /joint_states')).out)
      .toEqual(['Type: sensor_msgs/msg/JointState', 'Publisher count: 1', 'Subscription count: 0']);
    const verbose = (await run('ros2 topic info /joint_states -v')).out;
    expect(verbose).toContain('Node name: joint_state_broadcaster');
    expect(verbose).toContain('Endpoint type: PUBLISHER');
    expect(verbose).toContain('  History (Depth): KEEP_LAST (10)');
    expect((await run('ros2 topic type /clock')).out).toEqual(['rosgraph_msgs/msg/Clock']);
  });

  it('measures the rate with hz', async () => {
    const parsed = parseCommand('ros2 topic hz /joint_states') as Parsed;
    const out: string[] = [];
    const ctrl = new AbortController();
    let sleeps = 0;
    const env = {
      graph: g,
      node: g.addNode('_hz', '/', 'cli'),
      wallNow: () => sim.time,
      sleep: async (ms: number) => {
        for (let t = 0; t < ms / 1000; t += FRAME) {
          sim.advance(FRAME, Infinity);
          ros.tick();
        }
        sleeps += 1;
        if (sleeps === 2) ctrl.abort();
      },
    };
    await runParsed(env, parsed, { out: (l) => out.push(l), err: (l) => out.push(l) }, ctrl.signal);
    const rate = Number(out.find((l) => l.startsWith('average rate:'))!.split(': ')[1]);
    expect(rate).toBeGreaterThan(45);
    expect(rate).toBeLessThan(55);
    expect(out[1]).toMatch(/^\tmin: [\d.]+s max: [\d.]+s std dev: [\d.]+s window: \d+$/);
  });

  it('publishes once', async () => {
    const { out } = await run('ros2 topic pub --once /chatter std_msgs/msg/String "{data: hi}"');
    expect(out).toEqual(['publisher: beginning loop', "publishing #1: std_msgs.msg.String(data='hi')", '']);
  });
});

describe('service', () => {
  it('lists services and their types', async () => {
    const { out } = await run('ros2 service list -t');
    expect(out).toContain('/sim/reset [std_srvs/srv/Trigger]');
    expect(out).toContain('/arm_controller/list_parameters [rcl_interfaces/srv/ListParameters]');
    expect((await run('ros2 service type /sim/reset')).out).toEqual(['std_srvs/srv/Trigger']);
  });

  it('calls a service like ros2 service call', async () => {
    const { code, out } = await run('ros2 service call /sim/reset std_srvs/srv/Trigger');
    expect(code).toBe(0);
    expect(out).toEqual([
      'requester: making request: std_srvs.srv.Trigger_Request()',
      '',
      'response:',
      "std_srvs.srv.Trigger_Response(success=True, message='Simulation reset')",
      '',
    ]);
    expect(resets).toBe(1);
  });
});

describe('action', () => {
  it('lists actions and shows info', async () => {
    expect((await run('ros2 action list -t')).out).toEqual([
      '/arm_controller/follow_joint_trajectory [control_msgs/action/FollowJointTrajectory]',
      '/gripper_controller/gripper_cmd [control_msgs/action/ParallelGripperCommand]',
    ]);
    expect((await run('ros2 action info /gripper_controller/gripper_cmd')).out).toEqual([
      'Action: /gripper_controller/gripper_cmd', 'Action clients: 0', 'Action servers: 1', '    /gripper_controller',
    ]);
  });

  it('sends a goal and prints the result', async () => {
    const { code, out } = await run(
      'ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand '
      + '"{command: {name: [gripper], position: [1.0]}}" --feedback',
    );
    expect(code).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('Waiting for an action server to become available...');
    expect(text).toMatch(/Goal accepted with ID: [0-9a-f]{32}/);
    expect(text).not.toContain('Feedback:'); // the gripper controller sends none, as in Lyrical
    expect(text).toContain('Result:\n    state:');
    expect(out.at(-1)).toBe('Goal finished with status: SUCCEEDED');
  });

  it('prints feedback with --feedback', async () => {
    const { code, out } = await run(
      'ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory '
      + '"{trajectory: {joint_names: [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll], '
      + 'points: [{positions: [0.2, 0, 0, 0, 0], time_from_start: {sec: 1}}]}}" --feedback',
    );
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('Feedback:');
    expect(out.at(-1)).toBe('Goal finished with status: SUCCEEDED');
  });

  it('Ctrl-C cancels the goal', async () => {
    const { out } = await run(
      'ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory '
      + '"{trajectory: {joint_names: [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll], '
      + 'points: [{positions: [1, 0, 0, 0, 0], time_from_start: {sec: 5}}]}}"',
      0.5,
    );
    expect(out).toContain('Canceling goal...');
    expect(out.at(-1)).toBe('Goal finished with status: CANCELED');
  });
});

describe('param', () => {
  it('lists, gets and sets parameters', async () => {
    const list = (await run('ros2 param list /arm_controller')).out;
    expect(list).toContain('  action_monitor_rate');
    expect(list).toContain('  constraints.goal_time');
    expect((await run('ros2 param get /arm_controller action_monitor_rate')).out).toEqual(['Double value is: 20.0']);
    expect((await run('ros2 param get /gripper_controller allow_stalling')).out).toEqual(['Boolean value is: True']);
    expect((await run('ros2 param set /arm_controller constraints.goal_time 5.0')).out).toEqual(['Set parameter successful']);
    expect((await run('ros2 param get /arm_controller constraints.goal_time')).out).toEqual(['Double value is: 5.0']);
    expect((await run('ros2 param set /arm_controller action_monitor_rate 5.0')).out)
      .toEqual(['Setting parameter failed: Trying to set a read-only parameter: action_monitor_rate.']);
    expect((await run('ros2 param list')).out).toContain('/gripper_controller:');
    expect((await run('ros2 param get /nope x')).err).toEqual(['Node not found: /nope']);
  });

  it('reads parameter values the way ros2 param set does', () => {
    expect(parseParamValue('true')).toEqual({ type: 1, bool_value: true });
    expect(parseParamValue('5')).toEqual({ type: 2, integer_value: 5 });
    expect(parseParamValue('5.0')).toEqual({ type: 3, double_value: 5 });
    expect(parseParamValue('abc')).toEqual({ type: 4, string_value: 'abc' });
    expect(parseParamValue('[1, 2]')).toEqual({ type: 7, integer_array_value: [1, 2] });
    expect(parseParamValue('[1, 2.5]')).toEqual({ type: 8, double_array_value: [1, 2.5] });
    expect(parseParamValue("['a', b]")).toEqual({ type: 9, string_array_value: ['a', 'b'] });
  });
});

describe('ros2 interface', () => {
  const VECTOR = ['\tfloat64 x', '\tfloat64 y', '\tfloat64 z'];

  it('show: expands nested types one tab deeper, without their comments, as ros2cli does', async () => {
    expect((await run('ros2 interface show geometry_msgs/msg/Twist')).out).toEqual([
      '# This expresses velocity in free space broken into its linear and angular parts.',
      '',
      'Vector3  linear', ...VECTOR,
      'Vector3  angular', ...VECTOR,
    ]);
    expect((await run('ros2 interface show geometry_msgs/msg/PoseStamped')).out).toEqual([
      '# A Pose with reference coordinate frame and timestamp',
      '',
      'std_msgs/Header header',
      '\tbuiltin_interfaces/Time stamp',
      '\t\tint32 sec',
      '\t\tuint32 nanosec',
      '\tstring frame_id',
      'Pose pose',
      '\tPoint position',
      '\t\tfloat64 x', '\t\tfloat64 y', '\t\tfloat64 z',
      '\tQuaternion orientation',
      '\t\tfloat64 x 0', '\t\tfloat64 y 0', '\t\tfloat64 z 0', '\t\tfloat64 w 1',
    ]);
  });

  it('show --no-comments drops comments and blank lines; --all-comments keeps the nested ones too', async () => {
    expect((await run('ros2 interface show --no-comments geometry_msgs/msg/Twist')).out)
      .toEqual(['Vector3  linear', ...VECTOR, 'Vector3  angular', ...VECTOR]);
    const all = (await run('ros2 interface show --all-comments geometry_msgs/msg/Twist')).out;
    expect(all.slice(2, 6)).toEqual(['Vector3  linear', '\t# This represents a vector in free space.', '', '\t# This is semantically different than a point.']);
  });

  it('show: services and actions keep their --- separators', async () => {
    expect((await run('ros2 interface show std_srvs/srv/Trigger')).out).toContain('---');
    expect((await run('ros2 interface show std_srvs/srv/Trigger')).out).toContain('bool success   # indicate successful run of triggered service');
  });

  it('show: names need three parts, and unknown packages and interfaces say which', async () => {
    expect((await run('ros2 interface show std_msgs/String')).err).toEqual(["Invalid name 'std_msgs/String'. Expected three parts separated by '/'"]);
    expect((await run('ros2 interface show nope_msgs/msg/X')).err).toEqual(["Unknown package 'nope_msgs'"]);
    expect((await run('ros2 interface show std_msgs/msg/Nope')).err).toEqual(["Interface 'msg/Nope' not found in package 'std_msgs'"]);
  });

  it('list: messages, services and actions, indented, or only the kinds asked for', async () => {
    const out = (await run('ros2 interface list')).out;
    expect(out[0]).toBe('Messages:');
    expect(out).toContain('    geometry_msgs/msg/Twist');
    expect(out.indexOf('Services:')).toBeGreaterThan(out.indexOf('    geometry_msgs/msg/Twist'));
    expect(out.indexOf('    std_srvs/srv/Trigger')).toBeGreaterThan(out.indexOf('Services:'));
    expect(out.indexOf('    control_msgs/action/FollowJointTrajectory')).toBeGreaterThan(out.indexOf('Actions:'));
    expect(out.some((l) => l.includes('_SendGoal'))).toBe(false);
    const actions = (await run('ros2 interface list -a')).out;
    expect(actions[0]).toBe('Actions:');
    expect(actions).not.toContain('Messages:');
  });

  it('packages and package: which packages have interfaces, and what one package has', async () => {
    const packages = (await run('ros2 interface packages')).out;
    expect(packages).toContain('geometry_msgs');
    expect(packages).toEqual([...packages].sort());
    expect((await run('ros2 interface packages -a')).out).toEqual(['control_msgs', 'example_interfaces']);
    expect((await run('ros2 interface package std_srvs')).out).toEqual(['std_srvs/srv/Empty', 'std_srvs/srv/SetBool', 'std_srvs/srv/Trigger']);
    expect((await run('ros2 interface package nope_msgs')).err).toEqual(["Unknown package 'nope_msgs'"]);
  });
});

describe('bad input never breaks the terminal', () => {
  it('reports malformed YAML, unknown fields and wrong types in one line each', async () => {
    expect((await run('ros2 topic pub --once /x std_msgs/String "{data: [}"')).err[0]).toMatch(/^Could not read the YAML argument: /);
    expect((await run('ros2 topic pub --once /x std_msgs/String "{nope: 1}"')).err)
      .toEqual(['nope: std_msgs/msg/String has no field "nope" (fields: data)']);
    expect((await run('ros2 service call /sim/reset std_srvs/srv/SetBool "{data: 3}"')).err)
      .toEqual(['data: expected true or false, got the number 3']);
    expect((await run(
      'ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand "{command: {position: x}}"',
    )).err).toEqual(['command.position: expected a list, got the text "x"']);
    expect((await run('ros2 topic echo')).err).toEqual(['usage: ros2 topic echo <topic> [--once] [--field <field>]...']);
    expect((await run('ros2 node list')).out).toContain('/simulator');
  });
});
