/**
 * The runtime's Start and Select states (microduck docs/robot/cheatsheet.md, pad-map mapper.rs):
 * limp (torque off), home (servos hold the home pose, after a 2 s ramp), policy, and resting
 * (the shutdown sit before going limp). The simulator has no power to cut, so shutdown is rest.
 */
export type PowerMode = 'limp' | 'home' | 'policy' | 'resting';
export type PowerEvent = 'start' | 'home' | 'rest' | 'shutdown';
export interface PowerChange {
  mode: PowerMode;
  /** Ramp the servos from where the joints are to the home pose. */
  ramp: boolean;
  controller: 'reset' | 'stop_moves' | 'forget' | 'shutdown_sit' | null;
  message: string;
}

/** The home ramp, seconds. */
export const RAMP_S = 2;
const HOME_MESSAGE = 'Home: press Start to run the policy.';
const POLICY_OFF = `Policy off, back to the home pose. ${HOME_MESSAGE}`;

export function powerEvent(mode: PowerMode, event: PowerEvent, canSit: boolean): PowerChange {
  if (event === 'home') return { mode: 'home', ramp: true, controller: 'stop_moves', message: POLICY_OFF };
  if (event === 'rest' || event === 'shutdown') {
    if (mode === 'policy' && canSit) return { mode: 'resting', ramp: false, controller: 'shutdown_sit', message: 'Sitting down to rest…' };
    return { mode: 'limp', ramp: false, controller: 'forget', message: 'Resting: torque off. Press Start to stand up.' };
  }
  switch (mode) {
    case 'limp': return { mode: 'home', ramp: true, controller: null, message: `Torque on, standing up. ${HOME_MESSAGE}` };
    case 'home': return { mode: 'policy', ramp: false, controller: 'reset', message: 'Policy on.' };
    case 'policy': return { mode: 'home', ramp: true, controller: 'stop_moves', message: POLICY_OFF };
    default: return { mode, ramp: false, controller: null, message: 'Sitting down to rest…' };
  }
}
