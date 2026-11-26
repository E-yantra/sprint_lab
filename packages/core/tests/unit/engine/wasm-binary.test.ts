import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compileScene, loadMujocoOnce } from '../../../src/engine/mujoco';
import { dependencyPath, enc } from '../../helpers';

it('loads MuJoCo from engine bytes the app already downloaded (so the download can show progress)', async () => {
  const wasm = new Uint8Array(readFileSync(dependencyPath('@mujoco/mujoco', 'mujoco.wasm')));
  // A wasm folder that does not exist: this only works if the given bytes are used.
  const mj = await loadMujocoOnce('/nonexistent/', wasm);
  const model = compileScene(mj, new Map([['scene.xml', enc('<mujoco><worldbody><geom size="0.1"/></worldbody></mujoco>')]]), 'scene.xml');
  expect(model.ngeom).toBe(1);
  model.delete();
});
