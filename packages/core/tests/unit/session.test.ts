import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadMujocoOnce, SceneError, type MainModule } from '../../src/engine/mujoco';
import { ExerciseError } from '../../src/exercise/manifest';
import { Session } from '../../src/session';
import { makeExercise } from '../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

const ARM = `<mujoco><compiler angle="radian"/><option gravity="0 0 0"/><worldbody><body>
  <joint name="elbow" type="hinge" range="-2 2"/><geom size="0.05"/>
</body></worldbody><actuator><position name="elbow" joint="elbow" kp="1" ctrlrange="-2 2"/></actuator></mujoco>`;

describe('Session.activate', () => {
  it('applies the initial pose, converting degrees to radians', () => {
    const { sim } = new Session(mj).activate(makeExercise(ARM, 'title: T\nscene: scene.xml\ninitial: { elbow: 90 }'));
    expect(sim.getJoints().elbow).toBeCloseTo(Math.PI / 2);
    expect(sim.getCtrl().elbow).toBeCloseTo(Math.PI / 2);
  });

  it('keeps radians as given when controls.units is rad', () => {
    const { sim } = new Session(mj).activate(
      makeExercise(ARM, 'title: T\nscene: scene.xml\ncontrols: { units: rad }\ninitial: { elbow: 0.5 }'),
    );
    expect(sim.getJoints().elbow).toBeCloseTo(0.5);
  });

  it('disposes the previous sim after a successful switch', () => {
    const session = new Session(mj);
    const first = session.activate(makeExercise(ARM));
    const second = session.activate(makeExercise(ARM));
    expect(first.sim.disposed).toBe(true);
    expect(second.sim.disposed).toBe(false);
    expect(session.current).toBe(second);
  });

  it('switches between scenes too big to be in memory together (HolA asks for a 512 MB arena each)', () => {
    // Two 1.1 GB arenas cannot both fit in MuJoCo's 2 GB of wasm memory.
    const BIG = ARM.replace('<mujoco>', '<mujoco><size memory="1100M"/>');
    const session = new Session(mj);
    const first = session.activate(makeExercise(BIG));
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {});
    let second;
    let printedText = '';
    try {
      second = session.activate(makeExercise(BIG));
      printedText = printed.mock.calls.flat().join('\n');
    } finally {
      printed.mockRestore();
    }
    // The first try runs out of memory and is retried: its alarming message stays out of the console.
    expect(printedText).not.toMatch(/Cannot enlarge memory/);
    expect(first.sim.disposed).toBe(true);
    expect(session.current).toBe(second);
    session.activate(makeExercise(ARM)); // and frees it again for the next test
  });

  it('still prints the out-of-memory message when the scene does not fit even alone', () => {
    const HUGE = ARM.replace('<mujoco>', '<mujoco><size memory="2100M"/>');
    const session = new Session(mj);
    session.activate(makeExercise(ARM));
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => session.activate(makeExercise(HUGE))).toThrow(/Could not allocate memory/);
      expect(printed.mock.calls.flat().join('\n')).toMatch(/Cannot enlarge memory/);
    } finally {
      printed.mockRestore();
    }
  });

  it('keeps the current exercise when the new scene does not compile', () => {
    const session = new Session(mj);
    const good = session.activate(makeExercise(ARM));
    expect(() => session.activate(makeExercise('<mujoco><worldbody><geom type="bogus"/></worldbody></mujoco>'))).toThrow(
      SceneError,
    );
    expect(session.current).toBe(good);
    expect(good.sim.disposed).toBe(false);
  });

  it('keeps the current exercise when front matter names a joint the scene lacks', () => {
    const session = new Session(mj);
    const good = session.activate(makeExercise(ARM));
    let err: unknown;
    try {
      session.activate(makeExercise(ARM, 'title: T\nscene: scene.xml\ninitial:\n  wrist: 10'));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ExerciseError);
    expect((err as Error).message).toContain('line 5: initial.wrist is not a joint in this scene');
    expect(session.current).toBe(good);
  });

  it('rejects a camera follow body or camera the scene lacks', () => {
    const session = new Session(mj);
    expect(() => session.activate(makeExercise(ARM, 'title: T\nscene: scene.xml\ncamera:\n  follow: drone'))).toThrow(
      'line 5: camera.follow: "drone" is not a body in this scene',
    );
    expect(() => session.activate(makeExercise(ARM, 'title: T\nscene: scene.xml\ncamera:\n  inset: belly'))).toThrow(
      'line 5: camera.inset: "belly" is not a camera in this scene (cameras: none)',
    );
  });

  it('resets a new exercise into its keyframe, and refuses a keyframe the scene lacks at its line', () => {
    const xml = `<mujoco><worldbody><body name="b" pos="0 0 1"><freejoint/><geom size="0.1"/></body></worldbody>
      <keyframe><key name="high" qpos="0 0 3 1 0 0 0"/></keyframe></mujoco>`;
    const { sim } = new Session(mj).activate(makeExercise(xml, 'title: T\nscene: scene.xml\nkeyframe: high'));
    expect(sim.getBodyPose('b').position[2]).toBeCloseTo(3, 9);
    sim.dispose();
    expect(() => new Session(mj).activate(makeExercise(xml, 'title: T\nscene: scene.xml\nkeyframe: low')))
      .toThrow('line 4: keyframe: "low" is not a keyframe in this scene (keyframes: high)');
  });

  it('throws the extra check\'s errors before replacing the running exercise', () => {
    const session = new Session(mj);
    const first = session.activate(makeExercise('<mujoco><worldbody/></mujoco>'));
    expect(() => session.activate(makeExercise('<mujoco><worldbody/></mujoco>'), () => [new ExerciseError('nope', 7)])).toThrow('line 7: nope');
    expect(session.current).toBe(first);
  });
});
