/** ROS time helpers and the /clock publisher (simulation time). */
import { DEFAULT_QOS, type Graph, type GraphNode, type Publisher, type RosTime } from './graph';

export function toRosTime(seconds: number): RosTime {
  let sec = Math.floor(seconds);
  let nanosec = Math.round((seconds - sec) * 1e9);
  if (nanosec >= 1e9) {
    sec += 1;
    nanosec -= 1e9;
  }
  return { sec, nanosec };
}

export function fromRosTime(t: RosTime): number {
  return t.sec + t.nanosec / 1e9;
}

export const fromRosDuration = fromRosTime;

/** Publishes rosgraph_msgs/Clock on /clock whenever the simulation time changes. */
export class ClockPublisher {
  private last = Number.NaN;
  private readonly pub: Publisher;

  constructor(graph: Graph, node: GraphNode, private readonly simTime: () => number) {
    this.pub = graph.createPublisher(node, '/clock', 'rosgraph_msgs/msg/Clock', { ...DEFAULT_QOS, depth: 1 });
  }

  tick(): void {
    const t = this.simTime();
    if (t === this.last) return;
    this.last = t;
    this.pub.publish({ clock: toRosTime(t) });
  }

  destroy(): void {
    this.pub.destroy();
  }
}

/**
 * Decides when to publish at an average of `hz` (of sim time), whatever the
 * frame rate: at 60 fps and 50 Hz it fires on 5 frames out of 6. It restarts
 * when time goes back (a sim reset).
 */
export class Ticker {
  private next = 0;
  private last = -Infinity;

  constructor(private readonly hz: number) {}

  due(now: number): boolean {
    if (now < this.last) this.next = now;
    this.last = now;
    if (now + 1e-9 < this.next) return false;
    const period = 1 / this.hz;
    this.next = this.next + period <= now ? now + period : this.next + period;
    return true;
  }
}
