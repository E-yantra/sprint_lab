/** joint_state_broadcaster: sensor_msgs/msg/JointState on /joint_states for every joint, at 50 Hz of sim time. */
import type { Sim } from '../../engine/sim';
import { Ticker, toRosTime } from '../clock';
import { type Graph, type GraphNode, type Publisher } from '../graph';
import { ParameterHost } from '../params';

export class JointStateBroadcaster {
  readonly node: GraphNode;
  private readonly pub: Publisher;
  private readonly params: ParameterHost;
  private readonly ticker: Ticker;
  /** Actuators acting on each joint (their forces add up to the joint's effort). */
  private readonly actuatorsOf: string[][];

  constructor(private readonly graph: Graph, private readonly sim: Sim, hz = 50) {
    this.node = graph.addNode('joint_state_broadcaster', '/', 'sim');
    this.params = new ParameterHost(graph, this.node);
    this.params.declare('use_sim_time', true, { readOnly: true });
    this.pub = graph.createPublisher(this.node, '/joint_states', 'sensor_msgs/msg/JointState');
    this.ticker = new Ticker(hz);
    this.actuatorsOf = sim.jointNames.map((j) => sim.actuators.filter((a) => a.joint === j).map((a) => a.name));
  }

  update(): void {
    const now = this.sim.time;
    if (!this.ticker.due(now)) return;
    const names = this.sim.jointNames;
    const q = this.sim.getJoints();
    const v = this.sim.getJointVelocities();
    const f = this.sim.getActuatorForces();
    this.pub.publish({
      header: { stamp: toRosTime(now), frame_id: '' },
      name: names,
      position: names.map((n) => q[n]),
      velocity: names.map((n) => v[n]),
      effort: this.actuatorsOf.map((list) => list.reduce((sum, a) => sum + f[a], 0)),
    });
  }

  destroy(): void {
    this.params.destroy();
    this.graph.removeNode(this.node.id);
  }
}
