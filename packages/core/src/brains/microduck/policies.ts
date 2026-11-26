/**
 * Opens the policies an exercise's brain: block maps, before the exercise replaces the running one,
 * and checks them against the compiled scene once it exists (Session.activate's check).
 */
import type { Sim } from '../../engine/sim';
import type { LoadedExercise } from '../../exercise/loader';
import { ExerciseError } from '../../exercise/manifest';
import { Policy, PolicyError, type Ort } from '../../policy/policy';
import type { BrainPolicies } from './brain';
import { ACTION_LEN, JOINTS, OBS_LEN, OBSERVATION_NAMES } from './constants';

/** The exports print default_joint_pos with three decimals. */
const HOME_TOLERANCE = 1e-3;

export interface LoadedBrain {
  policies: BrainPolicies;
  check(sim: Sim): ExerciseError[];
  release(): Promise<void>;
}

export async function loadBrainPolicies(ort: Ort, exercise: LoadedExercise): Promise<LoadedBrain> {
  const { manifest, lineOf } = exercise.parsed;
  const brain = manifest.brain;
  if (!brain) throw new Error('This exercise has no brain');
  const loaded: Array<[slot: string, path: string, policy: Policy]> = [];
  try {
    for (const [slot, path] of Object.entries(brain.policies)) {
      const where = `brain.policies.${slot}`;
      const bytes = exercise.files.get(path);
      if (!bytes) throw new ExerciseError(`${where}: ${path} is not among the exercise's files (map it under files:)`, lineOf(where));
      try {
        loaded.push([slot, path, await Policy.load(ort, bytes, { obs: OBS_LEN, act: ACTION_LEN, observationNames: OBSERVATION_NAMES })]);
      } catch (err) {
        if (err instanceof PolicyError) throw new ExerciseError(`${where}: ${path} ${err.message}`, lineOf(where));
        throw err;
      }
    }
  } catch (err) {
    await Promise.all(loaded.map(([, , p]) => p.release()));
    throw err;
  }
  const short = (names: readonly string[]) => `${names.slice(0, 2).join(', ')}, …`;
  return {
    policies: Object.fromEntries(loaded.map(([slot, , p]) => [slot, p])) as unknown as BrainPolicies,
    check(sim) {
      const errors: ExerciseError[] = [];
      const servos = sim.actuators.map((a) => a.name);
      const home = manifest.keyframe && sim.keyframes.includes(manifest.keyframe) ? sim.keyframeCtrl(manifest.keyframe) : null;
      for (const [slot, path, policy] of loaded) {
        const where = `brain.policies.${slot}`;
        const names = policy.jointNames;
        if (names && names.join(',') !== servos.join(',')) {
          errors.push(new ExerciseError(`${where}: ${path} drives ${short(names)} but the scene's servos are ${short(servos)}`, lineOf(where)));
          continue;
        }
        const pos = policy.defaultJointPos;
        if (pos && home && pos.some((v, i) => Math.abs(v - home[JOINTS[i]]) > HOME_TOLERANCE)) {
          errors.push(new ExerciseError(`${where}: ${path} was trained around another home pose than keyframe ${manifest.keyframe}`, lineOf(where)));
        }
      }
      return errors;
    },
    release: () => Promise.all(loaded.map(([, , p]) => p.release())).then(() => undefined),
  };
}
