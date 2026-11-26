/**
 * Everything ROS on the simulator side for one Sim: the joint state
 * broadcaster, /clock and /sim services, and the controllers from the layout.
 * Call tick() once per frame after Sim.advance; dispose() before the Sim goes.
 */
import type { Sim } from '../engine/sim';
import { toRosTime } from './clock';
import type { ControllerLayout } from './config';
import { JointStateBroadcaster } from './controllers/joint-state-broadcaster';
import { JointTrajectoryController } from './controllers/joint-trajectory';
import { ParallelGripperController } from './controllers/parallel-gripper';
import { SimServices } from './controllers/sim-services';
import type { Graph } from './graph';

export interface SimRos {
  tick(): void;
  abortAll(reason: string): void;
  dispose(): void;
}

export function attachSimRos(graph: Graph, sim: Sim, layout: ControllerLayout, hooks: { reset(): void }): SimRos {
  graph.now = () => toRosTime(sim.time);
  let services: SimServices;
  let broadcaster: JointStateBroadcaster;
  let controllers: Array<JointTrajectoryController | ParallelGripperController>;
  try {
    services = new SimServices(graph, sim, hooks);
    broadcaster = new JointStateBroadcaster(graph, sim);
    controllers = layout.map((c) => (c.kind === 'trajectory'
      ? new JointTrajectoryController(graph, sim, { name: c.name, joints: c.joints })
      : new ParallelGripperController(graph, sim, { name: c.name, joint: c.joint })));
  } catch (err) {
    // Leave no half-built simulator nodes behind (they would block the next attach).
    graph.removeOwner('sim');
    throw err;
  }
  return {
    tick() {
      for (const c of controllers) c.update();
      services.update();
      broadcaster.update();
    },
    abortAll(reason) {
      for (const c of controllers) c.abortAll(reason);
    },
    dispose() {
      for (const c of controllers) c.destroy();
      broadcaster.destroy();
      services.destroy();
    },
  };
}
