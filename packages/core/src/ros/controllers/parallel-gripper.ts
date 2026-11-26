/**
 * gripper_controller: a parallel_gripper_action_controller following
 * ros2_controllers 6.10 (Lyrical) for one joint. control_msgs/action/
 * ParallelGripperCommand on ~/gripper_cmd; the command is a JointState
 * (name: [gripper], position: [rad]). allow_stalling is true (the spec's
 * choice, matched by the real-arm node), so closing on an object succeeds
 * with stalled: true and keeps squeezing.
 */
import type { Sim } from '../../engine/sim';
import { ActionServer, type ServerGoal } from '../actions';
import { toRosTime } from '../clock';
import { LogLevel, type Graph, type GraphNode } from '../graph';
import { type Message } from '../messages';
import { ParameterHost } from '../params';
import { servoFor } from './joint-trajectory';

export interface GripperControllerConfig { name: string; joint: string }

interface Moving { goal: ServerGoal; target: number; stillSince: number | null }

export class ParallelGripperController {
  readonly node: GraphNode;
  private readonly actuator: string;
  private readonly params: ParameterHost;
  private readonly server: ActionServer;
  private moving: Moving | null = null;

  constructor(private readonly graph: Graph, private readonly sim: Sim, private readonly cfg: GripperControllerConfig) {
    this.actuator = servoFor(sim, cfg.joint);
    this.node = graph.addNode(cfg.name, '/', 'sim');
    const p = (this.params = new ParameterHost(graph, this.node));
    p.declare('joint', cfg.joint, { readOnly: true });
    p.declare('action_monitor_rate', 20.0, { readOnly: true });
    p.declare('goal_tolerance', 0.01);
    p.declare('allow_stalling', true);
    p.declare('stall_velocity_threshold', 0.001);
    p.declare('stall_timeout', 1.0);
    p.declare('max_effort', 10.0);
    p.declare('max_velocity', 0.1);
    p.declare('use_sim_time', true, { readOnly: true });
    this.server = new ActionServer(graph, this.node, '~/gripper_cmd', 'control_msgs/action/ParallelGripperCommand', {
      goal: (goal) => {
        const problem = this.validate(goal.command as Message);
        if (problem) graph.log(this.node, LogLevel.ERROR, problem);
        return problem === null;
      },
      accepted: (handle) => this.start(handle),
    });
  }

  get busy(): boolean {
    return this.moving !== null;
  }

  update(): void {
    const m = this.moving;
    if (!m) return;
    const now = this.sim.time;
    const q = this.sim.getJoints()[this.cfg.joint];
    const v = this.sim.getJointVelocities()[this.cfg.joint];
    if (m.goal.cancelRequested) {
      this.sim.setCtrl(this.actuator, q);
      this.moving = null;
      m.goal.canceled(this.result(false, false));
      return;
    }
    // No feedback: Lyrical's parallel_gripper_action_controller never publishes any.
    const reached = Math.abs(q - m.target) < this.params.get<number>('goal_tolerance');
    if (reached) {
      this.moving = null;
      m.goal.succeed(this.result(false, true));
      return;
    }
    if (Math.abs(v) >= this.params.get<number>('stall_velocity_threshold')) {
      m.stillSince = null;
      return;
    }
    m.stillSince ??= now;
    if (now - m.stillSince < this.params.get<number>('stall_timeout')) return;
    this.moving = null;
    if (this.params.get<boolean>('allow_stalling')) {
      m.goal.succeed(this.result(true, false));
    } else {
      this.sim.setCtrl(this.actuator, q);
      m.goal.abort(this.result(true, false));
    }
  }

  abortAll(reason: string): void {
    const m = this.moving;
    if (!m) return;
    this.moving = null;
    this.graph.log(this.node, LogLevel.WARN, reason);
    m.goal.abort(this.result(false, false));
  }

  destroy(): void {
    this.moving = null;
    this.server.destroy();
    this.params.destroy();
    this.graph.removeNode(this.node.id);
  }

  private validate(command: Message): string | null {
    const names = command.name as string[];
    const positions = command.position as number[];
    if (positions.length === 0) return 'Gripper goal has no position.';
    if (!positions.every(Number.isFinite)) return `Gripper goal position is not a finite number: [${positions.join(', ')}].`;
    if (names.length > 0 && !names.includes(this.cfg.joint)) {
      return `Gripper goal names [${names.join(', ')}] but this controller drives "${this.cfg.joint}".`;
    }
    if (names.length > 0 && names.length !== positions.length) return 'Gripper goal needs one position per joint name.';
    return null;
  }

  private start(goal: ServerGoal): void {
    if (this.moving) this.moving.goal.canceled(this.result(false, false));
    const command = goal.goal.command as Message;
    const names = command.name as string[];
    const target = (command.position as number[])[names.length > 0 ? names.indexOf(this.cfg.joint) : 0];
    this.sim.setCtrl(this.actuator, target);
    goal.execute();
    this.moving = { goal, target, stillSince: null };
  }

  private state(): Message {
    const j = this.cfg.joint;
    return {
      header: { stamp: toRosTime(this.sim.time), frame_id: '' },
      name: [j],
      position: [this.sim.getJoints()[j]],
      velocity: [this.sim.getJointVelocities()[j]],
      effort: [this.sim.getActuatorForces()[this.actuator]],
    };
  }

  private result(stalled: boolean, reached: boolean): Message {
    return { state: this.state(), stalled, reached_goal: reached };
  }
}
