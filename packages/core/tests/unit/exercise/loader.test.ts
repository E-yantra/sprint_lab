import { gzipSync, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ExerciseError } from '../../../src/exercise/manifest';
import {
  DROPPED_EXERCISE_PATH, isValidExerciseId, LoadError, loadExerciseFromEntries, loadExerciseFromUrl, normalizeEntries, unzipEntries,
} from '../../../src/exercise/loader';
import { enc, memoryFetch } from '../../helpers';

const SITE = 'https://lab.test/';
const EX = `${SITE}exercises/01/`;
const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

const EXERCISE_MD = `---
title: Hello
scene: scene.xml
files:
  so101.xml: ../../robots/so101/so101.xml
  assets/: ../../robots/so101/assets/
---
## Goal
`;

const site = () => memoryFetch({
  [`${EX}exercise.md`]: EXERCISE_MD,
  [`${EX}scene.xml`]: '<scene/>',
  [`${SITE}robots/so101/so101.xml`]: '<arm/>',
  [`${SITE}robots/so101/assets/files.json`]: '["a.stl","b.stl"]',
  [`${SITE}robots/so101/assets/a.stl`]: 'A',
  [`${SITE}robots/so101/assets/b.stl`]: 'B',
});

describe('loadExerciseFromUrl', () => {
  it('loads exercise.md, the scene, listed files and listed folders', async () => {
    const ex = await loadExerciseFromUrl(EX, site());
    expect(ex.parsed.manifest.title).toBe('Hello');
    expect([...ex.files.keys()].sort()).toEqual(['assets/a.stl', 'assets/b.stl', 'scene.xml', 'so101.xml']);
    expect(text(ex.files.get('so101.xml'))).toBe('<arm/>');
    expect(text(ex.files.get('assets/b.stl'))).toBe('B');
  });

  it('resolves Markdown asset paths against the exercise folder', async () => {
    const ex = await loadExerciseFromUrl(EX, site());
    expect(ex.assetUrl('joints.png')).toBe(`${EX}joints.png`);
  });

  it('accepts an exercise URL without a trailing slash', async () => {
    const ex = await loadExerciseFromUrl(EX.slice(0, -1), site());
    expect(ex.files.has('scene.xml')).toBe(true);
  });

  it('fails with the URL of a missing file', async () => {
    const fetch = memoryFetch({ [`${EX}exercise.md`]: EXERCISE_MD });
    await expect(loadExerciseFromUrl(EX, fetch)).rejects.toThrow(LoadError);
    await expect(loadExerciseFromUrl(EX, fetch)).rejects.toThrow(/scene\.xml|so101\.xml|files\.json/);
  });

  it('rejects a files key that escapes the exercise', async () => {
    const fetch = memoryFetch({
      [`${EX}exercise.md`]: '---\ntitle: T\nscene: scene.xml\nfiles:\n  ../evil.xml: x.xml\n---\n',
    });
    await expect(loadExerciseFromUrl(EX, fetch)).rejects.toThrow(ExerciseError);
    await expect(loadExerciseFromUrl(EX, fetch)).rejects.toThrow(/line 5/);
  });

  it('unzips listed .gz files and mounts them under their original name', async () => {
    const fetch = memoryFetch({
      [`${EX}exercise.md`]: EXERCISE_MD,
      [`${EX}scene.xml`]: '<scene/>',
      [`${SITE}robots/so101/so101.xml`]: '<arm/>',
      [`${SITE}robots/so101/assets/files.json`]: '["a.stl.gz"]',
      [`${SITE}robots/so101/assets/a.stl.gz`]: gzipSync(strToU8('MESH')),
    });
    const ex = await loadExerciseFromUrl(EX, fetch);
    expect([...ex.files.keys()]).toContain('assets/a.stl');
    expect(ex.files.has('assets/a.stl.gz')).toBe(false);
    expect(text(ex.files.get('assets/a.stl'))).toBe('MESH');
  });

  it('unzips an explicit files entry whose source ends in .gz', async () => {
    const fetch = memoryFetch({
      [`${EX}exercise.md`]: '---\ntitle: T\nscene: scene.xml\nfiles:\n  part.stl: part.stl.gz\n---\n',
      [`${EX}scene.xml`]: '<scene/>',
      [`${EX}part.stl.gz`]: gzipSync(strToU8('PART')),
    });
    expect(text((await loadExerciseFromUrl(EX, fetch)).files.get('part.stl'))).toBe('PART');
  });

  it('accepts a .gz the server already unzipped (sent with Content-Encoding: gzip)', async () => {
    const fetch = memoryFetch({
      [`${EX}exercise.md`]: '---\ntitle: T\nscene: scene.xml\nfiles:\n  part.stl: part.stl.gz\n---\n',
      [`${EX}scene.xml`]: '<scene/>',
      [`${EX}part.stl.gz`]: 'solid already-decoded',
    });
    expect(text((await loadExerciseFromUrl(EX, fetch)).files.get('part.stl'))).toBe('solid already-decoded');
  });

  it('names the file when a .gz download is corrupt', async () => {
    const fetch = memoryFetch({
      [`${EX}exercise.md`]: '---\ntitle: T\nscene: scene.xml\nfiles:\n  part.stl: part.stl.gz\n---\n',
      [`${EX}scene.xml`]: '<scene/>',
      [`${EX}part.stl.gz`]: gzipSync(strToU8('PART'.repeat(100))).slice(0, 12), // truncated
    });
    await expect(loadExerciseFromUrl(EX, fetch)).rejects.toThrow(/part\.stl\.gz/);
  });

  it('reports download progress against a total known before the first file arrives', async () => {
    const reports: Array<{ done: number; total: number; bytes: number }> = [];
    await loadExerciseFromUrl(EX, site(), (p) => reports.push({ ...p }));
    // scene.xml + so101.xml + assets/a.stl + assets/b.stl
    expect(reports.map((r) => r.total)).toEqual([4, 4, 4, 4, 4]);
    expect(reports.map((r) => r.done)).toEqual([0, 1, 2, 3, 4]);
    // '<scene/>' 8 + '<arm/>' 6 + 'A' 1 + 'B' 1
    expect(reports.at(-1)!.bytes).toBe(16);
  });

  it('reports progress for a drop, counting only the files fetched from the app', async () => {
    const reports: Array<{ done: number; total: number }> = [];
    await loadExerciseFromEntries(
      new Map([['exercise.md', enc(EXERCISE_MD)], ['scene.xml', enc('<my-scene/>')]]),
      {
        name: 'drop', appExerciseUrl: `${SITE}exercises/dropped/`, fetchBytes: site(),
        makeObjectUrl: (p: string) => `blob:${p}`, onProgress: (p) => reports.push({ done: p.done, total: p.total }),
      },
    );
    expect(reports.at(-1)).toEqual({ done: 3, total: 3 }); // so101.xml + 2 meshes; scene.xml came from the drop
  });

  it('rejects a malformed files.json', async () => {
    const broken = memoryFetch({
      [`${EX}exercise.md`]: EXERCISE_MD,
      [`${EX}scene.xml`]: '<scene/>',
      [`${SITE}robots/so101/so101.xml`]: '<arm/>',
      [`${SITE}robots/so101/assets/files.json`]: '{"not":"a list"}',
    });
    await expect(loadExerciseFromUrl(EX, broken)).rejects.toThrow(/files\.json must be a list/);
  });
});

describe('normalizeEntries', () => {
  it('strips a single wrapping folder, as made by zipping a folder', () => {
    const out = normalizeEntries(new Map([['my-scene/scene.xml', enc('x')], ['my-scene/assets/a.stl', enc('a')]]));
    expect([...out.keys()].sort()).toEqual(['assets/a.stl', 'scene.xml']);
  });

  it('normalises Windows separators and ignores macOS junk and folder entries', () => {
    const out = normalizeEntries(new Map([
      ['assets\\a.stl', enc('a')],
      ['scene.xml', enc('x')],
      ['__MACOSX/._scene.xml', enc('junk')],
      ['.DS_Store', enc('junk')],
      ['assets/', enc('')],
    ]));
    expect([...out.keys()].sort()).toEqual(['assets/a.stl', 'scene.xml']);
  });

  it('rejects paths that escape the drop, naming the path', () => {
    expect(() => normalizeEntries(new Map([['../evil.xml', enc('x')]]))).toThrow(/"\.\.\/evil\.xml"/);
    expect(() => normalizeEntries(new Map([['/etc/passwd', enc('x')]]))).toThrow(LoadError);
  });
});

describe('loadExerciseFromEntries', () => {
  const opts = (fetchBytes = site()) => ({
    name: 'my-scene',
    appExerciseUrl: `${SITE}exercises/dropped/`,
    fetchBytes,
    makeObjectUrl: (path: string) => `blob:${path}`,
  });

  it('loads a bare scene.xml as an exercise titled after the drop', async () => {
    const ex = await loadExerciseFromEntries(new Map([['scene.xml', enc('<s/>')], ['other.xml', enc('<o/>')]]), opts());
    expect(ex.parsed.manifest.scene).toBe('scene.xml');
    expect(ex.parsed.manifest.title).toBe('my-scene');
    expect(ex.parsed.body).toBe('');
  });

  it('picks the only top-level .xml when there is no scene.xml', async () => {
    const ex = await loadExerciseFromEntries(new Map([['robot.xml', enc('<r/>')], ['parts/p.xml', enc('<p/>')]]), opts());
    expect(ex.parsed.manifest.scene).toBe('robot.xml');
  });

  it('asks for a scene.xml when several top-level .xml files are present', async () => {
    await expect(loadExerciseFromEntries(new Map([['a.xml', enc('')], ['b.xml', enc('')]]), opts())).rejects.toThrow(
      /Several \.xml files.*a\.xml, b\.xml/,
    );
  });

  it('explains what is missing when there is no scene at all', async () => {
    await expect(loadExerciseFromEntries(new Map([['notes.txt', enc('')]]), opts())).rejects.toThrow(/No scene found/);
  });

  it('uses dropped files first and fetches the rest (the shared robot) from the app', async () => {
    const fetch = site();
    const ex = await loadExerciseFromEntries(
      new Map([['exercise.md', enc(EXERCISE_MD)], ['scene.xml', enc('<my-scene/>')]]),
      opts(fetch),
    );
    expect(text(ex.files.get('scene.xml'))).toBe('<my-scene/>');
    expect(text(ex.files.get('so101.xml'))).toBe('<arm/>');
    expect(ex.files.has('assets/a.stl')).toBe(true);
    expect(fetch.requested).not.toContain(`${SITE}exercises/dropped/scene.xml`);
  });

  it('opens a .zip made before the theme folders: its ../../robots/ paths still find the shared robots', async () => {
    const fetch = site();
    const ex = await loadExerciseFromEntries(
      new Map([['exercise.md', enc(EXERCISE_MD)], ['scene.xml', enc('<my-scene/>')]]),
      { ...opts(fetch), appExerciseUrl: `${SITE}${DROPPED_EXERCISE_PATH}` },
    );
    expect(text(ex.files.get('so101.xml'))).toBe('<arm/>');
    expect(text(ex.files.get('assets/b.stl'))).toBe('B');
  });

  it('names the path as written when a file is missing at both depths', async () => {
    const md = EXERCISE_MD.replace('../../robots/so101/so101.xml', '../../robots/gone/gone.xml').replace('  assets/: ../../robots/so101/assets/\n', '');
    await expect(loadExerciseFromEntries(
      new Map([['exercise.md', enc(md)], ['scene.xml', enc('<s/>')]]),
      { ...opts(), appExerciseUrl: `${SITE}${DROPPED_EXERCISE_PATH}` },
    )).rejects.toThrow(`${SITE}exercises/robots/gone/gone.xml`);
  });

  it('serves dropped images as object URLs and other paths from the app', async () => {
    const ex = await loadExerciseFromEntries(new Map([['scene.xml', enc('<s/>')], ['img/map.png', enc('png')]]), opts());
    expect(ex.assetUrl('img/map.png')).toBe('blob:img/map.png');
    expect(ex.assetUrl('missing.png')).toBe(`${SITE}exercises/dropped/missing.png`);
  });
});

describe('unzipEntries', () => {
  it('round-trips a zip', () => {
    const zip = zipSync({ 'scene.xml': strToU8('<s/>'), 'assets/a.stl': strToU8('A') });
    const out = unzipEntries(zip);
    expect(text(out.get('assets/a.stl'))).toBe('A');
  });

  it('gives a readable error for a file that is not a zip', () => {
    expect(() => unzipEntries(enc('not a zip'))).toThrow('That file is not a readable .zip archive');
  });
});

describe('isValidExerciseId', () => {
  it.each(['lerobot-so101/01-hello-arm', 'cube_table', 'A1', 'pacbot/2a-maze-navigation'])('accepts %s', (id) => expect(isValidExerciseId(id)).toBe(true));
  it.each(['', '../x', 'a/b/c', 'a//b', '/a', 'a/', 'a/../b', '-x', 'a b', 'x'.repeat(65), `a/${'x'.repeat(65)}`])(
    'rejects %s', (id) => expect(isValidExerciseId(id)).toBe(false),
  );
});

describe('python files', () => {
  const PY_MD = '---\ntitle: Py\nscene: scene.xml\npython:\n  starter: main.py\n  files: [lib/helpers.py]\n---\n';

  it('downloads the starter and extra files with the exercise', async () => {
    const fetch = memoryFetch({
      [`${EX}exercise.md`]: PY_MD,
      [`${EX}scene.xml`]: '<scene/>',
      [`${EX}main.py`]: 'print(1)\n',
      [`${EX}lib/helpers.py`]: 'X = 1\n',
    });
    const ex = await loadExerciseFromUrl(EX, fetch);
    expect(text(ex.files.get('main.py'))).toBe('print(1)\n');
    expect(text(ex.files.get('lib/helpers.py'))).toBe('X = 1\n');
  });

  it('takes them from a dropped folder', async () => {
    const ex = await loadExerciseFromEntries(new Map([
      ['exercise.md', enc(PY_MD)], ['scene.xml', enc('<scene/>')], ['main.py', enc('x = 1\n')], ['lib/helpers.py', enc('')],
    ]), { name: 'drop', appExerciseUrl: `${SITE}exercises/dropped/`, fetchBytes: memoryFetch({}), makeObjectUrl: () => 'blob:x' });
    expect(text(ex.files.get('main.py'))).toBe('x = 1\n');
  });
});

describe('DROPPED_EXERCISE_PATH', () => {
  it('sits as deep as a published theme/exercise, so a zip of one finds the shared robots, even on a sub-path site', () => {
    const base = new URL(DROPPED_EXERCISE_PATH, 'https://e-yantra.github.io/physical-ai-sim-lab/');
    expect(new URL('../../../robots/so101/so101.xml', base).href).toBe('https://e-yantra.github.io/physical-ai-sim-lab/robots/so101/so101.xml');
  });
});
