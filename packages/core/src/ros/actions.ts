/**
 * ROS 2 actions on top of the graph, built the way rcl builds them: three
 * services (<name>/_action/send_goal, cancel_goal, get_result) and two topics
 * (<name>/_action/feedback, status). The simulated controllers are servers;
 * `ros2 action send_goal` is a client. Python's rclpy (Plan 2b) speaks the
 * same wire protocol, so either side can be TypeScript or Python.
 */
import {
  DEFAULT_QOS, type Graph, type GraphNode, type Publisher, type RosTime, type ServiceClient, type ServiceServer, type Subscription,
} from './graph';
import { type ActionDef, type Message } from './messages';
import { resolveName } from './names';

export const GoalStatus = { UNKNOWN: 0, ACCEPTED: 1, EXECUTING: 2, CANCELING: 3, SUCCEEDED: 4, CANCELED: 5, ABORTED: 6 } as const;
export const STATUS_NAMES = ['UNKNOWN', 'ACCEPTED', 'EXECUTING', 'CANCELING', 'SUCCEEDED', 'CANCELED', 'ABORTED'];
export const CancelCode = { NONE: 0, REJECTED: 1, UNKNOWN_GOAL_ID: 2, GOAL_TERMINATED: 3 } as const;

export type Uuid = number[];
export const uuidHex = (u: Uuid): string => u.map((b) => b.toString(16).padStart(2, '0')).join('');
export const randomUuid = (): Uuid => Array.from(crypto.getRandomValues(new Uint8Array(16)));

const ACTIVE = new Set<number>([GoalStatus.ACCEPTED, GoalStatus.EXECUTING, GoalStatus.CANCELING]);
const CANCELABLE = new Set<number>([GoalStatus.ACCEPTED, GoalStatus.EXECUTING]);
/** Ended goals kept for late get_result calls. */
const KEEP_ENDED = 100;
const isZeroUuid = (u: Uuid) => u.every((b) => b === 0);
const isZeroTime = (t: RosTime) => t.sec === 0 && t.nanosec === 0;
const notAfter = (a: RosTime, b: RosTime) => a.sec < b.sec || (a.sec === b.sec && a.nanosec <= b.nanosec);

export interface ServerGoal {
  readonly id: string;
  readonly uuid: Uuid;
  readonly goal: Message;
  readonly status: number;
  readonly cancelRequested: boolean;
  execute(): void;
  publishFeedback(feedback: Message): void;
  succeed(result?: Message): void;
  abort(result?: Message): void;
  canceled(result?: Message): void;
}

export interface ActionServerHandlers {
  /** Accept (true) or reject (false) a new goal. Default: accept. */
  goal?(goal: Message): boolean;
  /** Called (asynchronously, after the client got its answer) for each accepted goal. */
  accepted(handle: ServerGoal): void;
  /** Accept (true) or reject (false) a cancel request. Default: accept. */
  cancel?(handle: ServerGoal): boolean;
}

interface GoalRecord {
  handle: ServerGoal;
  uuid: Uuid;
  stamp: RosTime;
  status: number;
  cancelRequested: boolean;
  result: Message | null;
  waiters: Array<(r: Message) => void>;
}

export class ActionServer {
  readonly name: string;
  readonly type: string;
  private readonly def: ActionDef;
  private readonly goals = new Map<string, GoalRecord>();
  private readonly feedbackPub: Publisher;
  private readonly statusPub: Publisher;
  private readonly servers: ServiceServer[];
  private destroyed = false;

  constructor(private readonly graph: Graph, node: GraphNode, name: string, type: string, private readonly handlers: ActionServerHandlers) {
    this.type = graph.interfaces.resolve(type, 'action');
    this.def = graph.interfaces.action(this.type);
    this.name = resolveName(name, node.namespace, node.name);
    const base = `${this.name}/_action`;
    this.feedbackPub = graph.createPublisher(node, `${base}/feedback`, this.def.feedbackMessage);
    this.statusPub = graph.createPublisher(node, `${base}/status`, 'action_msgs/msg/GoalStatusArray',
      { ...DEFAULT_QOS, depth: 1, durability: 'transient_local' });
    this.servers = [
      graph.createService(node, `${base}/send_goal`, this.def.sendGoal, (req) => this.onSendGoal(req)),
      graph.createService(node, `${base}/cancel_goal`, 'action_msgs/srv/CancelGoal', (req) => this.onCancel(req)),
      graph.createService(node, `${base}/get_result`, this.def.getResult, (req) => this.onGetResult(req)),
    ];
  }

  activeGoals(): ServerGoal[] {
    return [...this.goals.values()].filter((g) => ACTIVE.has(g.status)).map((g) => g.handle);
  }

  destroy(): void {
    if (this.destroyed) return;
    for (const g of this.goals.values()) this.finish(g, GoalStatus.ABORTED, {});
    this.destroyed = true;
    this.feedbackPub.destroy();
    this.statusPub.destroy();
    for (const s of this.servers) s.destroy();
  }

  private onSendGoal(req: Message): Message {
    const uuid = (req.goal_id as { uuid: Uuid }).uuid;
    const goal = req.goal as Message;
    const stamp = this.graph.now();
    if (this.handlers.goal && !this.handlers.goal(goal)) return { accepted: false, stamp };
    const record = this.track(uuid, goal, stamp);
    this.publishStatus();
    queueMicrotask(() => {
      if (!this.destroyed && ACTIVE.has(record.status)) this.handlers.accepted(record.handle);
    });
    return { accepted: true, stamp };
  }

  private track(uuid: Uuid, goal: Message, stamp: RosTime): GoalRecord {
    const id = uuidHex(uuid);
    const record = { uuid, stamp, status: GoalStatus.ACCEPTED as number, cancelRequested: false, result: null, waiters: [] } as unknown as GoalRecord;
    record.handle = {
      id,
      uuid,
      goal,
      get status() { return record.status; },
      get cancelRequested() { return record.cancelRequested; },
      execute: () => {
        if (record.status !== GoalStatus.ACCEPTED) return;
        record.status = GoalStatus.EXECUTING;
        this.publishStatus();
      },
      publishFeedback: (feedback) => {
        if (ACTIVE.has(record.status) && !this.destroyed) this.feedbackPub.publish({ goal_id: { uuid }, feedback });
      },
      succeed: (result = {}) => this.finish(record, GoalStatus.SUCCEEDED, result),
      abort: (result = {}) => this.finish(record, GoalStatus.ABORTED, result),
      canceled: (result = {}) => this.finish(record, GoalStatus.CANCELED, result),
    };
    this.goals.set(id, record);
    return record;
  }

  private finish(record: GoalRecord, status: number, result: Message): void {
    if (!ACTIVE.has(record.status)) return;
    record.status = status;
    record.result = this.graph.interfaces.fill(this.def.result, result);
    this.publishStatus();
    for (const resolve of record.waiters.splice(0)) resolve({ status, result: record.result });
    const ended = [...this.goals.entries()].filter(([, g]) => !ACTIVE.has(g.status));
    for (const [key] of ended.slice(0, Math.max(0, ended.length - KEEP_ENDED))) this.goals.delete(key);
  }

  private onCancel(req: Message): Message {
    const info = req.goal_info as { goal_id: { uuid: Uuid }; stamp: RosTime };
    const { uuid } = info.goal_id;
    let candidates: GoalRecord[];
    if (isZeroUuid(uuid)) {
      candidates = [...this.goals.values()].filter((g) => isZeroTime(info.stamp) || notAfter(g.stamp, info.stamp));
    } else {
      const target = this.goals.get(uuidHex(uuid));
      if (!target) return { return_code: CancelCode.UNKNOWN_GOAL_ID, goals_canceling: [] };
      const older = isZeroTime(info.stamp) ? [] : [...this.goals.values()].filter((g) => g !== target && notAfter(g.stamp, info.stamp));
      candidates = [target, ...older];
    }
    const cancelable = candidates.filter((g) => CANCELABLE.has(g.status));
    if (!isZeroUuid(uuid) && cancelable.length === 0) return { return_code: CancelCode.GOAL_TERMINATED, goals_canceling: [] };
    const canceling = cancelable.filter((g) => (this.handlers.cancel ? this.handlers.cancel(g.handle) : true));
    for (const g of canceling) {
      g.status = GoalStatus.CANCELING;
      g.cancelRequested = true;
    }
    if (canceling.length > 0) this.publishStatus();
    return {
      return_code: canceling.length > 0 || cancelable.length === 0 ? CancelCode.NONE : CancelCode.REJECTED,
      goals_canceling: canceling.map((g) => ({ goal_id: { uuid: g.uuid }, stamp: g.stamp })),
    };
  }

  private onGetResult(req: Message): Message | Promise<Message> {
    const record = this.goals.get(uuidHex((req.goal_id as { uuid: Uuid }).uuid));
    if (!record) return { status: GoalStatus.UNKNOWN, result: this.graph.interfaces.defaults(this.def.result) };
    if (record.result) return { status: record.status, result: record.result };
    return new Promise((resolve) => record.waiters.push(resolve));
  }

  private publishStatus(): void {
    if (this.destroyed) return;
    this.statusPub.publish({
      status_list: [...this.goals.values()].map((g) => ({ goal_info: { goal_id: { uuid: g.uuid }, stamp: g.stamp }, status: g.status })),
    });
  }
}

export interface ClientGoal {
  readonly accepted: boolean;
  readonly id: string;
  readonly uuid: Uuid;
  result(): Promise<{ status: number; result: Message }>;
  cancel(): Promise<Message>;
}

export class ActionClient {
  readonly name: string;
  readonly type: string;
  private readonly def: ActionDef;
  private readonly sendGoalClient: ServiceClient;
  private readonly cancelClient: ServiceClient;
  private readonly resultClient: ServiceClient;
  private readonly feedbackSub: Subscription;
  private readonly feedbackCallbacks = new Map<string, (fb: Message) => void>();

  constructor(graph: Graph, node: GraphNode, name: string, type: string) {
    this.type = graph.interfaces.resolve(type, 'action');
    this.def = graph.interfaces.action(this.type);
    this.name = resolveName(name, node.namespace, node.name);
    const base = `${this.name}/_action`;
    this.sendGoalClient = graph.createClient(node, `${base}/send_goal`, this.def.sendGoal);
    this.cancelClient = graph.createClient(node, `${base}/cancel_goal`, 'action_msgs/srv/CancelGoal');
    this.resultClient = graph.createClient(node, `${base}/get_result`, this.def.getResult);
    this.feedbackSub = graph.createSubscription(node, `${base}/feedback`, this.def.feedbackMessage, (m) => {
      this.feedbackCallbacks.get(uuidHex((m.goal_id as { uuid: Uuid }).uuid))?.(m.feedback as Message);
    });
  }

  isServerReady(): boolean {
    return this.sendGoalClient.isReady() && this.cancelClient.isReady() && this.resultClient.isReady();
  }

  async sendGoal(goal: Message, onFeedback?: (fb: Message) => void): Promise<ClientGoal> {
    const uuid = randomUuid();
    const id = uuidHex(uuid);
    if (onFeedback) this.feedbackCallbacks.set(id, onFeedback);
    const response = await this.sendGoalClient.call({ goal_id: { uuid }, goal });
    const accepted = Boolean(response.accepted);
    if (!accepted) this.feedbackCallbacks.delete(id);
    return {
      accepted,
      id,
      uuid,
      result: async () => {
        try {
          const r = await this.resultClient.call({ goal_id: { uuid } });
          return { status: Number(r.status), result: r.result as Message };
        } finally {
          this.feedbackCallbacks.delete(id);
        }
      },
      cancel: () => this.cancelClient.call({ goal_info: { goal_id: { uuid }, stamp: { sec: 0, nanosec: 0 } } }),
    };
  }

  destroy(): void {
    this.sendGoalClient.destroy();
    this.cancelClient.destroy();
    this.resultClient.destroy();
    this.feedbackSub.destroy();
    this.feedbackCallbacks.clear();
  }
}
