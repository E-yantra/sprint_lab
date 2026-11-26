/** ROS log lines in the default ROS 2 console format, for the terminal. */

export type ConsoleKind = 'out' | 'err' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | 'system';

/** The fields of rcl_interfaces/msg/Log that the terminal shows. */
export interface LogLike { stamp: { sec: number; nanosec: number }; level: number; name: string; msg: string }

const LEVELS: Record<number, [string, ConsoleKind]> = {
  10: ['DEBUG', 'debug'], 20: ['INFO', 'info'], 30: ['WARN', 'warn'], 40: ['ERROR', 'error'], 50: ['FATAL', 'fatal'],
};

/** [LEVEL] [sec.nanosec] [node]: message */
export function formatLog(log: LogLike): { kind: ConsoleKind; text: string } {
  const [label, kind] = LEVELS[log.level] ?? ['INFO', 'info'];
  const time = `${log.stamp.sec}.${String(log.stamp.nanosec).padStart(9, '0')}`;
  return { kind, text: `[${label}] [${time}] [${log.name}]: ${log.msg}` };
}
