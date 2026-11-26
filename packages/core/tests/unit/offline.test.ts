import { describe, expect, it } from 'vitest';
import { exerciseFileUrls } from '../../src/offline';
import { memoryFetch } from '../helpers';

const SITE = 'https://lab.test/';
const MD = `---
title: A
scene: scene.xml
files:
  so101.xml: ../../robots/so101/so101.xml
  assets/: ../../robots/so101/assets/
---
`;

describe('exerciseFileUrls', () => {
  it('lists every URL the listed exercises need, so the service worker can keep them offline', async () => {
    const fetch = memoryFetch({
      [`${SITE}exercises/a/exercise.md`]: MD,
      [`${SITE}exercises/a/scene.xml`]: '<s/>',
      [`${SITE}robots/so101/so101.xml`]: '<arm/>',
      [`${SITE}robots/so101/assets/files.json`]: '["m.stl.gz"]',
      [`${SITE}robots/so101/assets/m.stl.gz`]: 'M',
    });
    const urls = await exerciseFileUrls([`${SITE}exercises/a/`], fetch);
    expect(urls.sort()).toEqual([
      `${SITE}exercises/a/exercise.md`,
      `${SITE}exercises/a/scene.xml`,
      `${SITE}robots/so101/assets/files.json`,
      `${SITE}robots/so101/assets/m.stl.gz`,
      `${SITE}robots/so101/so101.xml`,
    ]);
  });

  it('skips an exercise that fails to load and still lists the others', async () => {
    const fetch = memoryFetch({
      [`${SITE}exercises/ok/exercise.md`]: '---\ntitle: OK\nscene: s.xml\n---\n',
      [`${SITE}exercises/ok/s.xml`]: '<s/>',
    });
    const urls = await exerciseFileUrls([`${SITE}exercises/missing/`, `${SITE}exercises/ok/`], fetch);
    expect(urls).toContain(`${SITE}exercises/ok/s.xml`);
  });
});
