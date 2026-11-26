/**
 * For test files that open the same exercise in many tests: compile each scene
 * once and hand every test its own copy of the compiled model (MuJoCo's copy
 * constructor), instead of compiling the 18 MB SO-101 for every test. In the file:
 *
 *   vi.mock('../../../src/engine/mujoco', async (real) => (await import('../../compile-once')).compileOnce(await real()));
 */
import { createHash } from 'node:crypto';
import type * as Mujoco from '../src/engine/mujoco';

type MujocoModule = typeof Mujoco;

/** The same scene: same main file and the same bytes in every file. */
function sceneKey(files: Map<string, Uint8Array>, scenePath: string): string {
  const hash = createHash('sha1').update(scenePath);
  for (const path of [...files.keys()].sort()) hash.update(`\0${path}\0`).update(files.get(path)!);
  return hash.digest('hex');
}

export function compileOnce(real: MujocoModule): MujocoModule {
  const compiled = new Map<string, Mujoco.MjModel>();
  const compileScene: MujocoModule['compileScene'] = (mj, files, scenePath) => {
    const key = sceneKey(files, scenePath);
    let model = compiled.get(key);
    if (!model) {
      model = real.compileScene(mj, files, scenePath);
      compiled.set(key, model);
    }
    return new mj.MjModel(model);
  };
  return { ...real, compileScene };
}
