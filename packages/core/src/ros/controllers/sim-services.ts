/**
 * The simulator's own ROS interfaces (simulator only: they do not exist on the
 * real arm): /clock, the /sim/reset service and /sim/<body>/pose for every
 * free body (30 Hz of sim time, frame "world").
 */
import type { Sim } from '../../engine/sim';
import { ClockPublisher, Ticker, toRosTime } from '../clock';
import { LogLevel, type Graph, type GraphNode, type Publisher } from '../graph';

export class SimServices {
  readonly node: GraphNode;
  private readonly clock: ClockPublisher;
  private readonly poses: Array<{ body: string; pub: Publisher }> = [];
  private readonly poseTicker = new Ticker(30);

  constructor(private readonly graph: Graph, private readonly sim: Sim, hooks: { reset(): void }) {
    this.node = graph.addNode('simulator', '/', 'sim');
    this.clock = new ClockPublisher(graph, this.node, () => sim.time);
    graph.createService(this.node, '/sim/reset', 'std_srvs/srv/Trigger', () => {
      hooks.reset();
      return { success: true, message: 'Simulation reset' };
    });
    for (const body of sim.freeBodies) {
      try {
        this.poses.push({ body, pub: graph.createPublisher(this.node, `/sim/${body}/pose`, 'geometry_msgs/msg/PoseStamped') });
      } catch {
        graph.log(this.node, LogLevel.WARN, `No pose topic for body "${body}": its name is not a valid ROS name.`);
      }
    }
  }

  update(): void {
    this.clock.tick();
    if (!this.poseTicker.due(this.sim.time)) return;
    const stamp = toRosTime(this.sim.time);
    for (const { body, pub } of this.poses) {
      const { position: [x, y, z], quaternion: [w, qx, qy, qz] } = this.sim.getBodyPose(body);
      pub.publish({ header: { stamp, frame_id: 'world' }, pose: { position: { x, y, z }, orientation: { x: qx, y: qy, z: qz, w } } });
    }
  }

  destroy(): void {
    this.graph.removeNode(this.node.id);
  }
}
