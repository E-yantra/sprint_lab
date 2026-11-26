/**
 * Which controllers the simulated robot offers over ROS: the exercise's `ros:`
 * section if it has one, else one arm_controller over every position servo
 * plus a gripper_controller when there is a joint named "gripper" (which gives
 * the SO-101 interface contract with no front matter).
 */
import type { Sim } from '../engine/sim';
import type { ControllerSpec, RosConfig } from '../exercise/manifest';

export type ControllerLayout = Array<{ name: string } & ControllerSpec>;

export function controllerLayout(sim: Sim, ros?: RosConfig): ControllerLayout {
  if (ros) return Object.entries(ros.controllers).map(([name, spec]) => ({ name, ...spec }));
  const servoJoints = [...new Set(sim.actuators.filter((a) => a.joint !== null && sim.isServo(a.name)).map((a) => a.joint as string))];
  const layout: ControllerLayout = [];
  const arm = servoJoints.filter((j) => j !== 'gripper');
  if (arm.length > 0) layout.push({ name: 'arm_controller', kind: 'trajectory', joints: arm });
  if (servoJoints.includes('gripper')) layout.push({ name: 'gripper_controller', kind: 'gripper', joint: 'gripper' });
  return layout;
}
