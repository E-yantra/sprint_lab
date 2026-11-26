import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readFileList } from '../../../src/ui/drop';

const fakeFile = (name: string, text: string, webkitRelativePath = '') =>
  ({ name, webkitRelativePath, arrayBuffer: async () => strToU8(text).buffer }) as unknown as File;

describe('readFileList', () => {
  it('unzips a single .zip and names it after the file', async () => {
    const zip = zipSync({ 'scene.xml': strToU8('<s/>') });
    const file = { name: 'door-scene.zip', webkitRelativePath: '', arrayBuffer: async () => zip.buffer } as unknown as File;
    const dropped = await readFileList([file]);
    expect(dropped.name).toBe('door-scene');
    expect([...dropped.entries.keys()]).toEqual(['scene.xml']);
  });

  it('keeps folder-relative paths from a folder picker and names it after the folder', async () => {
    const dropped = await readFileList([
      fakeFile('scene.xml', '<s/>', 'my-scene/scene.xml'),
      fakeFile('a.stl', 'A', 'my-scene/assets/a.stl'),
    ]);
    expect(dropped.name).toBe('my-scene');
    expect([...dropped.entries.keys()].sort()).toEqual(['my-scene/assets/a.stl', 'my-scene/scene.xml']);
  });

  it('uses plain names for loose files', async () => {
    const dropped = await readFileList([fakeFile('robot.xml', '<r/>')]);
    expect([...dropped.entries.keys()]).toEqual(['robot.xml']);
  });
});
