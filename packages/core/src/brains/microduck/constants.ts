/**
 * The Microduck's policy contract (microduck runtime duck-control/src/obs.rs, release 0.17.8):
 * obs[1,61] -> actions[1,14] at 50 Hz, joints in this order — the ONNX metadata's joint_names,
 * which is also robot_allcollisions.xml's actuator order.
 */
export const JOINTS = [
  'left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle',
  'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll',
  'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle',
] as const;
export const OBS_LEN = 61;
export const ACTION_LEN = 14;
export const OBSERVATION_NAMES = [
  'base_ang_vel', 'projected_gravity', 'joint_pos', 'joint_vel', 'actions', 'command', 'head_command', 'body_command',
] as const;
/** neck_pitch, head_pitch, head_yaw, head_roll: the head low-pass covers these. */
export const HEAD_JOINTS = [5, 6, 7, 8];
/** One control step: 4 physics steps of 0.005 s. */
export const CONTROL_DT = 0.02;
export const TRUNK = 'trunk_base';
/** Gyro without the noise attribute (sensors.xml), as infer_policy.py reads it. */
export const GYRO = 'imu_ang_vel';
/** The runtime's walk-or-stand threshold on the twist magnitude. */
export const STANDING_THRESHOLD = 0.05;
