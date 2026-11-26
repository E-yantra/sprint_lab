/**
 * Holds the running exercise. A new exercise is compiled and checked before
 * the old one is disposed, so a broken drop never leaves the page empty. The
 * one exception: when there is not memory for both (HolA's scenes each ask for
 * a 512 MB arena, of MuJoCo's 2 GB), the old one goes first.
 */
import { SceneError, withoutMemoryMessages, type MainModule } from './engine/mujoco';
import { Sim } from './engine/sim';
import type { LoadedExercise } from './exercise/loader';
import { ExerciseError, validateNames } from './exercise/manifest';
import { toRadians } from './exercise/units';

export interface Active {
  sim: Sim;
  exercise: LoadedExercise;
}

export class Session {
  private active: Active | null = null;

  constructor(private readonly mj: MainModule) {}

  get current(): Active | null {
    return this.active;
  }

  /** check: more errors about the compiled scene (e.g. a brain's policies); thrown like the rest, before the old exercise goes. */
  activate(exercise: LoadedExercise, check?: (sim: Sim) => ExerciseError[]): Active {
    const { manifest } = exercise.parsed;
    let sim: Sim;
    try {
      // With an exercise running this try may run out of memory; it is retried below.
      sim = this.active
        ? withoutMemoryMessages(() => Sim.load(this.mj, exercise.files, manifest.scene))
        : Sim.load(this.mj, exercise.files, manifest.scene);
    } catch (err) {
      if (!this.active || !(err instanceof SceneError) || !/Could not allocate memory/i.test(err.message)) throw err;
      this.active.sim.dispose();
      this.active = null;
      sim = Sim.load(this.mj, exercise.files, manifest.scene);
    }
    try {
      const errors = validateNames(exercise.parsed, {
        joints: sim.jointNames,
        actuators: sim.actuators.map((a) => a.name),
        servoJoints: sim.actuators.filter((a) => a.joint !== null && sim.isServo(a.name)).map((a) => a.joint as string),
        bodies: sim.bodyNames,
        cameras: sim.cameras,
        keyframes: sim.keyframes,
      });
      if (errors.length === 0 && check) errors.push(...check(sim));
      if (errors.length > 0) throw new ExerciseError(errors.map((e) => e.message).join('\n'));
      const units = manifest.controls.units;
      sim.setInitial(Object.fromEntries(
        Object.entries(manifest.initial).map(([joint, value]) => [joint, toRadians(value, units)]),
      ));
      sim.setKeyframe(manifest.keyframe ?? null);
      sim.reset();
    } catch (err) {
      sim.dispose();
      throw err;
    }
    this.active?.sim.dispose();
    this.active = { sim, exercise };
    return this.active;
  }
}
