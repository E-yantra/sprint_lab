/**
 * arm_controller: a joint_trajectory_controller following ros2_controllers 6.10
 * (Lyrical) for the simulated arm. It offers control_msgs/action/
 * FollowJointTrajectory on ~/follow_joint_trajectory and trajectory_msgs/msg/
 * JointTrajectory on ~/joint_trajectory, and drives the position servos
 * through Sim.setCtrl while (and only while) it follows a trajectory, so the
 * sliders keep working the rest of the time.
 */
import type { Sim } from '../../engine/sim';
import { ActionServer, type ServerGoal } from '../actions';
import { fromRosDuration, fromRosTime, toRosTime } from '../clock';
import { LogLevel, type Graph, type GraphNode, type RosTime, type Subscription } from '../graph';
import { type Message } from '../messages';
import { ParameterHost } from '../params';
import { sampleTrajectory, type Waypoint } from './spline';

export const TrajectoryError = {
  SUCCESSFUL: 0, INVALID_GOAL: -1, INVALID_JOINTS: -2, OLD_HEADER_TIMESTAMP: -3,
  PATH_TOLERANCE_VIOLATED: -4, GOAL_TOLERANCE_VIOLATED: -5,
} as const;
/** std::numeric_limits<float>::epsilon(): the largest final velocity ros2_controllers counts as zero. */
const FLOAT_EPSILON = 1.1920929e-7;
/** ros2_controllers 6.10's result for a goal that a newer one replaced (it ends aborted). */
export const PREEMPTED = 'Current goal preempted by new incoming action.';

export interface TrajectoryControllerConfig { name: string; joints: string[] }

interface Tolerances { path: number[]; goal: number[]; velocity: number[]; goalTime: number }
interface Following {
  start: Waypoint;
  points: Waypoint[];
  goal: ServerGoal | null;
  tolerances: Tolerances;
  feedbackPeriod: number;
  lastFeedback: number;
}

/** The position servo that drives `joint`. */
export function servoFor(sim: Sim, joint: string): string {
  const actuator = sim.actuators.find((a) => a.joint === joint && sim.isServo(a.name));
  if (!actuator) throw new Error(`Joint "${joint}" has no position actuator, so a controller cannot drive it`);
  return actuator.name;
}

export class JointTrajectoryController {
  readonly node: GraphNode;
  readonly joints: string[];
  private readonly actuators: string[];
  private readonly params: ParameterHost;
  private readonly server: ActionServer;
  private readonly topic: Subscription;
  private following: Following | null = null;

  constructor(private readonly graph: Graph, private readonly sim: Sim, cfg: TrajectoryControllerConfig) {
    this.joints = [...cfg.joints];
    this.actuators = this.joints.map((j) => servoFor(sim, j));
    this.node = graph.addNode(cfg.name, '/', 'sim');
    const p = (this.params = new ParameterHost(graph, this.node));
    p.declare('joints', this.joints, { readOnly: true });
    p.declare('command_interfaces', ['position'], { readOnly: true });
    p.declare('state_interfaces', ['position', 'velocity'], { readOnly: true });
    p.declare('allow_partial_joints_goal', false, { readOnly: true });
    p.declare('allow_nonzero_velocity_at_trajectory_end', false, { readOnly: true });
    p.declare('allow_trajectory_replacement', true, { readOnly: true });
    p.declare('action_monitor_rate', 20.0, { readOnly: true });
    p.declare('interpolation_method', 'splines', { readOnly: true });
    p.declare('constraints.stopped_velocity_tolerance', 0.01);
    p.declare('constraints.goal_time', 10.0);
    for (const j of this.joints) {
      p.declare(`constraints.${j}.trajectory`, 0.0);
      p.declare(`constraints.${j}.goal`, 0.0);
    }
    p.declare('use_sim_time', true, { readOnly: true });
    this.server = new ActionServer(graph, this.node, '~/follow_joint_trajectory', 'control_msgs/action/FollowJointTrajectory', {
      goal: (goal) => this.acceptable(goal.trajectory as Message, goal),
      accepted: (handle) => this.start(handle.goal.trajectory as Message, handle),
    });
    this.topic = graph.createSubscription(this.node, '~/joint_trajectory', 'trajectory_msgs/msg/JointTrajectory', (msg) => {
      if (this.acceptable(msg, null)) this.start(msg, null);
    });
  }

  get busy(): boolean {
    return this.following !== null;
  }

  update(): void {
    const f = this.following;
    if (!f) return;
    const now = this.sim.time;
    const sample = sampleTrajectory(f.start, f.points, now);
    sample.positions.forEach((q, j) => this.sim.setCtrl(this.actuators[j], q));
    const actual = this.actual();
    const error = sample.positions.map((q, j) => q - actual.positions[j]);
    if (f.goal && now - f.lastFeedback >= f.feedbackPeriod - 1e-9) {
      f.lastFeedback = now;
      f.goal.publishFeedback({
        header: { stamp: toRosTime(now), frame_id: '' },
        joint_names: this.joints,
        desired: { positions: sample.positions, velocities: sample.velocities, accelerations: sample.accelerations },
        actual: { positions: actual.positions, velocities: actual.velocities },
        error: { positions: error, velocities: sample.velocities.map((v, j) => v - actual.velocities[j]) },
        index: sample.index,
      });
    }
    if (f.goal?.cancelRequested) {
      this.hold(actual.positions);
      this.following = null;
      f.goal.canceled({ error_code: TrajectoryError.SUCCESSFUL, error_string: '' });
      return;
    }
    if (!sample.finished) {
      const j = error.findIndex((e, i) => f.tolerances.path[i] > 0 && Math.abs(e) > f.tolerances.path[i]);
      if (j >= 0) this.abort(TrajectoryError.PATH_TOLERANCE_VIOLATED, `Aborted due to path tolerance violation on joint ${this.joints[j]}.`);
      return;
    }
    const target = f.points[f.points.length - 1];
    const finalVelocities = target.velocities ?? this.joints.map(() => 0);
    const reached = target.positions.every((q, i) => f.tolerances.goal[i] <= 0 || Math.abs(q - actual.positions[i]) <= f.tolerances.goal[i])
      && finalVelocities.every((v, i) => f.tolerances.velocity[i] <= 0 || Math.abs(v - actual.velocities[i]) <= f.tolerances.velocity[i]);
    if (reached) {
      this.following = null;
      f.goal?.succeed({ error_code: TrajectoryError.SUCCESSFUL, error_string: '' });
    } else if (now > target.time + f.tolerances.goalTime) {
      this.abort(TrajectoryError.GOAL_TOLERANCE_VIOLATED, 'Aborted due to goal tolerance violation.');
    }
  }

  abortAll(reason: string): void {
    const f = this.following;
    if (!f) return;
    this.following = null;
    f.goal?.abort({ error_code: TrajectoryError.INVALID_GOAL, error_string: reason });
  }

  destroy(): void {
    this.following = null;
    this.server.destroy();
    this.topic.destroy();
    this.params.destroy();
    this.graph.removeNode(this.node.id);
  }

  private acceptable(trajectory: Message, goal: Message | null): boolean {
    const problem = this.validate(trajectory, goal);
    if (problem) this.graph.log(this.node, LogLevel.ERROR, problem);
    return problem === null;
  }

  private validate(trajectory: Message, goal: Message | null): string | null {
    if (goal && ((goal.multi_dof_trajectory as Message).points as unknown[]).length > 0) {
      return 'Multi-DOF trajectories are not supported.';
    }
    const names = trajectory.joint_names as string[];
    if (names.length !== this.joints.length || new Set(names).size !== names.length || !this.joints.every((j) => names.includes(j))) {
      return `Joints on incoming goal don't match the controller joints. Expected [${this.joints.join(', ')}], got [${names.join(', ')}].`;
    }
    const points = trajectory.points as Message[];
    if (points.length === 0) return 'Empty trajectory: it has no points.';
    // Stricter than ros2_controllers, which passes NaN on to the hardware: a NaN command would make the arm go limp.
    for (const [i, point] of points.entries()) {
      for (const field of ['positions', 'velocities', 'accelerations'] as const) {
        const values = point[field] as number[];
        const bad = values.findIndex((v) => !Number.isFinite(v));
        if (bad >= 0) return `Point ${i} has a value that is not a finite number: ${field}[${names[bad]}] = ${values[bad]}.`;
      }
    }
    // The checks below and their messages are ros2_controllers 6.10's (validate_trajectory_msg).
    const last = points[points.length - 1];
    if (!this.params.get<boolean>('allow_nonzero_velocity_at_trajectory_end')) {
      const velocities = last.velocities as number[];
      const moving = velocities.findIndex((v) => Math.abs(v) > FLOAT_EPSILON);
      if (moving >= 0) return `Velocity of last trajectory point of joint ${names[moving]} is not zero: ${velocities[moving].toFixed(15)}`;
    }
    const stamp = fromRosTime((trajectory.header as Message).stamp as RosTime);
    if (stamp !== 0) {
      const end = stamp + fromRosDuration(last.time_from_start as RosTime);
      if (end < this.sim.time) return `Received trajectory with non-zero start time (${stamp.toFixed(6)}) that ends in the past (${end.toFixed(6)})`;
    }
    const n = this.joints.length;
    let previous = -1;
    for (const [i, point] of points.entries()) {
      const positions = point.positions as number[];
      const velocities = point.velocities as number[];
      const accelerations = point.accelerations as number[];
      if (positions.length !== n) return `Point ${i} has ${positions.length} positions; expected ${n}.`;
      if (velocities.length !== 0 && velocities.length !== n) return `Point ${i} has ${velocities.length} velocities; expected 0 or ${n}.`;
      if (accelerations.length !== 0 && accelerations.length !== n) return `Point ${i} has ${accelerations.length} accelerations; expected 0 or ${n}.`;
      if ((point.effort as number[]).length > 0) {
        return "Trajectories with effort fields are only supported for controllers using the 'effort' command interface.";
      }
      const t = fromRosDuration(point.time_from_start as RosTime);
      if (t <= previous) return `Point ${i}: time_from_start must increase from point to point.`;
      previous = t;
    }
    return null;
  }

  private start(trajectory: Message, handle: ServerGoal | null): void {
    this.following?.goal?.abort({ error_code: TrajectoryError.INVALID_GOAL, error_string: PREEMPTED });
    const now = this.sim.time;
    const stamp = fromRosTime((trajectory.header as Message).stamp as RosTime);
    const t0 = stamp === 0 ? now : stamp;
    const order = this.joints.map((j) => (trajectory.joint_names as string[]).indexOf(j));
    const pick = (values: number[]) => (values.length > 0 ? order.map((i) => values[i]) : undefined);
    const points = (trajectory.points as Message[]).map((p) => ({
      time: t0 + fromRosDuration(p.time_from_start as RosTime),
      positions: pick(p.positions as number[])!,
      velocities: pick(p.velocities as number[]),
      accelerations: pick(p.accelerations as number[]),
    }));
    const actual = this.actual();
    this.following = {
      start: { time: now, positions: actual.positions, velocities: actual.velocities, accelerations: this.joints.map(() => 0) },
      points,
      goal: handle,
      tolerances: this.tolerances(handle?.goal),
      feedbackPeriod: 1 / this.params.get<number>('action_monitor_rate'),
      lastFeedback: -Infinity,
    };
    handle?.execute();
  }

  /**
   * Per-joint tolerances: the goal's value when > 0, none when < 0, else the
   * parameter. As in ros2_controllers, the goal's velocity tolerance defaults
   * to constraints.stopped_velocity_tolerance, so success waits for the arm to stop.
   */
  private tolerances(goal: Message | undefined): Tolerances {
    const pick = (list: unknown, joint: string, param: string, field = 'position'): number => {
      const entry = (list as Message[] | undefined)?.find((e) => e.name === joint);
      const value = entry ? Number(entry[field]) : 0;
      if (value > 0) return value;
      if (value < 0) return 0;
      return this.params.get<number>(param);
    };
    const goalTime = goal ? fromRosDuration(goal.goal_time_tolerance as RosTime) : 0;
    return {
      path: this.joints.map((j) => pick(goal?.path_tolerance, j, `constraints.${j}.trajectory`)),
      goal: this.joints.map((j) => pick(goal?.goal_tolerance, j, `constraints.${j}.goal`)),
      velocity: this.joints.map((j) => pick(goal?.goal_tolerance, j, 'constraints.stopped_velocity_tolerance', 'velocity')),
      goalTime: goalTime > 0 ? goalTime : this.params.get<number>('constraints.goal_time'),
    };
  }

  private abort(code: number, message: string): void {
    const f = this.following!;
    this.following = null;
    this.hold(this.actual().positions);
    this.graph.log(this.node, LogLevel.WARN, message);
    f.goal?.abort({ error_code: code, error_string: message });
  }

  private hold(positions: number[]): void {
    positions.forEach((q, j) => this.sim.setCtrl(this.actuators[j], q));
  }

  private actual(): { positions: number[]; velocities: number[] } {
    const q = this.sim.getJoints();
    const v = this.sim.getJointVelocities();
    return { positions: this.joints.map((j) => q[j]), velocities: this.joints.map((j) => v[j]) };
  }
}
