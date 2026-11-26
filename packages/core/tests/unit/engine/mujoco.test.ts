import { beforeAll, describe, expect, it } from 'vitest';
import {
  compileScene, loadMujocoOnce, readName, SceneError, type MainModule,
} from '../../../src/engine/mujoco';
import { enc, so101Files } from '../../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

describe('compileScene', () => {
  it('compiles the Menagerie SO-101 from in-memory files, resolving <include> and meshes', () => {
    const files = so101Files();
    files.set('scene.xml', enc('<mujoco><include file="so101.xml"/></mujoco>'));
    const model = compileScene(mj, files, 'scene.xml');
    expect(model.nu).toBe(6);
    expect(model.njnt).toBe(6);
    model.delete();
  });

  it('turns a missing include into a SceneError naming the file, without the MuJoCo prefix', () => {
    const files = new Map([['scene.xml', enc('<mujoco><include file="so101.xml"/></mujoco>')]]);
    let caught: unknown;
    try {
      compileScene(mj, files, 'scene.xml');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(SceneError);
    expect((caught as Error).message).toContain("Error opening file 'so101.xml'");
    expect((caught as Error).message).not.toMatch(/^MuJoCo Error/);
  });

  it('reports an invalid keyword with its line', () => {
    const files = new Map([['scene.xml', enc('<mujoco><worldbody><geom type="bogus"/></worldbody></mujoco>')]]);
    expect(() => compileScene(mj, files, 'scene.xml')).toThrow(/invalid keyword: 'bogus'[\s\S]*line 1/);
  });

  it('compiles the 18 MB SO-101 without MjVFS (its addBuffer took ~9 s; the browser load must stay fast)', () => {
    const files = so101Files();
    files.set('scene.xml', enc('<mujoco><include file="so101.xml"/></mujoco>'));
    const module = mj as unknown as { MjVFS: new (...args: unknown[]) => unknown };
    const original = module.MjVFS;
    expect(original).toBeTypeOf('function');
    let made = 0;
    module.MjVFS = function (...args: unknown[]) {
      made += 1;
      return new original(...args);
    } as unknown as typeof original;
    try {
      compileScene(mj, files, 'scene.xml').delete();
    } finally {
      module.MjVFS = original;
    }
    expect(made).toBe(0);
  });

  it('leaves no temporary files behind, after success or failure', () => {
    const before = mj.FS.readdir('/').length;
    compileScene(mj, new Map([['scene.xml', enc('<mujoco/>')]]), 'scene.xml').delete();
    expect(() => compileScene(mj, new Map([['scene.xml', enc('<mujoco><bogus/></mujoco>')]]), 'scene.xml')).toThrow();
    expect(mj.FS.readdir('/').length).toBe(before);
  });

  it('does not leak its temporary folder into error messages', () => {
    const files = new Map([['scene.xml', enc('<mujoco><asset><mesh file="missing.stl"/></asset></mujoco>')]]);
    expect(() => compileScene(mj, files, 'scene.xml')).toThrow(/missing\.stl/);
    expect(() => compileScene(mj, files, 'scene.xml')).not.toThrow(/\/mjscene-/);
  });

  it('rejects file paths that would escape the scene folder', () => {
    const files = new Map([['scene.xml', enc('<mujoco/>')], ['../evil.xml', enc('<mujoco/>')]]);
    expect(() => compileScene(mj, files, 'scene.xml')).toThrow(/"\.\.\/evil\.xml"/);
  });

  it('rejects a scene path that is not among the files', () => {
    expect(() => compileScene(mj, new Map(), 'scene.xml')).toThrow(SceneError);
    expect(() => compileScene(mj, new Map(), 'scene.xml')).toThrow(/scene\.xml/);
  });
});

describe('readName', () => {
  it('returns the name of named objects and an empty string for unnamed ones', () => {
    const files = new Map([['scene.xml', enc(`<mujoco><worldbody>
      <body><joint type="hinge"/><geom size=".1"/></body>
      <body pos="1 0 0"><joint name="named" type="slide"/><geom size=".1"/></body>
    </worldbody></mujoco>`)]]);
    const model = compileScene(mj, files, 'scene.xml');
    expect(readName(model, model.name_jntadr[0])).toBe('');
    expect(readName(model, model.name_jntadr[1])).toBe('named');
    model.delete();
  });
});
