import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build script without type declarations
import { writeAssetListings, writeExerciseIndex } from '../../scripts/build-index.mjs';
// @ts-expect-error plain .mjs build script without type declarations
import { packPython } from '../../scripts/pack-python.mjs';

function fixture(): string {
  const pub = mkdtempSync(join(tmpdir(), 'simlab-'));
  mkdirSync(join(pub, 'robots/arm/assets'), { recursive: true });
  writeFileSync(join(pub, 'robots/arm/arm.xml'), '<arm/>');
  writeFileSync(join(pub, 'robots/arm/assets/b.stl'), 'B');
  writeFileSync(join(pub, 'robots/arm/assets/a.stl'), 'A');
  mkdirSync(join(pub, 'exercises/02-two'), { recursive: true });
  mkdirSync(join(pub, 'exercises/01-one'), { recursive: true });
  mkdirSync(join(pub, 'exercises/no-md'), { recursive: true });
  writeFileSync(join(pub, 'exercises/02-two/exercise.md'), '---\ntitle: Second\nscene: s.xml\n---\n');
  writeFileSync(join(pub, 'exercises/01-one/exercise.md'), '---\r\ntitle: First\r\nscene: s.xml\r\n---\r\n');
  return pub;
}

describe('build-index', () => {
  it('writes a sorted files.json in every robots folder, listing meshes by their gzipped copy', () => {
    const pub = fixture();
    writeAssetListings(pub);
    expect(JSON.parse(readFileSync(join(pub, 'robots/arm/assets/files.json'), 'utf8'))).toEqual(['a.stl.gz', 'b.stl.gz']);
    expect(JSON.parse(readFileSync(join(pub, 'robots/arm/files.json'), 'utf8'))).toEqual(['arm.xml']);
  });

  it('writes gzipped copies of .stl/.obj/.msh meshes that unzip to the original bytes', () => {
    const pub = fixture();
    writeFileSync(join(pub, 'robots/arm/assets/c.OBJ'), 'v 0 0 0');
    writeAssetListings(pub);
    expect(new TextDecoder().decode(gunzipSync(readFileSync(join(pub, 'robots/arm/assets/a.stl.gz'))))).toBe('A');
    expect(JSON.parse(readFileSync(join(pub, 'robots/arm/assets/files.json'), 'utf8'))).toContain('c.OBJ.gz');
  });

  it('is stable when re-run (does not list its own files.json or re-compress .gz copies)', () => {
    const pub = fixture();
    writeAssetListings(pub);
    writeAssetListings(pub);
    expect(JSON.parse(readFileSync(join(pub, 'robots/arm/assets/files.json'), 'utf8'))).toEqual(['a.stl.gz', 'b.stl.gz']);
  });

  it('leaves files matching the folder\'s .indexignore out of its files.json, and does not gzip ignored meshes', () => {
    const pub = fixture();
    writeFileSync(join(pub, 'robots/arm/assets/a.part'), 'P');
    writeFileSync(join(pub, 'robots/arm/assets/.indexignore'), '# Onshape part metadata\n*.part\n\nb.stl  # unused by arm.xml\n');
    writeAssetListings(pub);
    expect(JSON.parse(readFileSync(join(pub, 'robots/arm/assets/files.json'), 'utf8'))).toEqual(['a.stl.gz']);
    expect(existsSync(join(pub, 'robots/arm/assets/b.stl.gz'))).toBe(false);
  });

  it('applies an .indexignore to its own folder only', () => {
    const pub = fixture();
    writeFileSync(join(pub, 'robots/arm/.indexignore'), '*.stl\n');
    writeAssetListings(pub);
    expect(JSON.parse(readFileSync(join(pub, 'robots/arm/files.json'), 'utf8'))).toEqual(['arm.xml']);
    expect(JSON.parse(readFileSync(join(pub, 'robots/arm/assets/files.json'), 'utf8'))).toEqual(['a.stl.gz', 'b.stl.gz']);
  });

  it('indexes exercise folders with an exercise.md, sorted by id, titled from front matter', () => {
    const pub = fixture();
    expect(writeExerciseIndex(pub)).toEqual([
      { id: '01-one', title: 'First' },
      { id: '02-two', title: 'Second' },
    ]);
    expect(JSON.parse(readFileSync(join(pub, 'exercises/index.json'), 'utf8'))).toHaveLength(2);
  });

  it('lists a theme folder\'s exercises as theme/exercise, under its title, themes in their order', () => {
    const pub = fixture();
    for (const [theme, title, order] of [['zeta-bots', 'Zeta Bots', 1], ['alpha-arm', 'Alpha Arm', 2]] as const) {
      mkdirSync(join(pub, `exercises/${theme}/1a-start`), { recursive: true });
      writeFileSync(join(pub, `exercises/${theme}/theme.yaml`), `title: ${title}\norder: ${order}\n`);
      writeFileSync(join(pub, `exercises/${theme}/1a-start/exercise.md`), `---\ntitle: ${title} 1A\nscene: s.xml\npython: { starter: m.py }\n---\n`);
    }
    mkdirSync(join(pub, 'exercises/zeta-bots/0-intro'));
    writeFileSync(join(pub, 'exercises/zeta-bots/0-intro/exercise.md'), '---\ntitle: Intro\nscene: s.xml\n---\n');
    expect(writeExerciseIndex(pub)).toEqual([
      { id: 'zeta-bots/0-intro', title: 'Intro', theme: 'Zeta Bots' },
      { id: 'zeta-bots/1a-start', title: 'Zeta Bots 1A', theme: 'Zeta Bots', python: true },
      { id: 'alpha-arm/1a-start', title: 'Alpha Arm 1A', theme: 'Alpha Arm', python: true },
      { id: '01-one', title: 'First' },
      { id: '02-two', title: 'Second' },
    ]);
  });

  it('names a theme by its folder when theme.yaml has no title, and puts unordered themes last', () => {
    const pub = fixture();
    mkdirSync(join(pub, 'exercises/my-theme/a'), { recursive: true });
    writeFileSync(join(pub, 'exercises/my-theme/theme.yaml'), 'order: 5\n');
    writeFileSync(join(pub, 'exercises/my-theme/a/exercise.md'), '---\ntitle: A\nscene: s.xml\n---\n');
    expect(writeExerciseIndex(pub)[0]).toEqual({ id: 'my-theme/a', title: 'A', theme: 'my-theme' });
  });

  it('refuses an exercise folder name the app could not open (?exercise= ids)', () => {
    const pub = fixture();
    mkdirSync(join(pub, 'exercises/03 my exercise'));
    writeFileSync(join(pub, 'exercises/03 my exercise/exercise.md'), '---\ntitle: Third\nscene: s.xml\n---\n');
    expect(() => writeExerciseIndex(pub)).toThrow(/"03 my exercise"/);
  });
});

it('packs the Python sources, skipping caches, into a zip the worker unpacks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'simlab-py-'));
  mkdirSync(join(dir, 'pkg/__pycache__'), { recursive: true });
  writeFileSync(join(dir, 'pkg/__init__.py'), 'X = 1\n');
  writeFileSync(join(dir, 'pkg/__pycache__/x.pyc'), 'junk');
  writeFileSync(join(dir, 'notes.txt'), 'not python');
  const out = join(dir, 'out/lib.zip');
  expect(packPython(dir, out)).toEqual(['pkg/__init__.py']);
  const entries = unzipSync(new Uint8Array(readFileSync(out)));
  expect(Object.keys(entries)).toEqual(['pkg/__init__.py']);
  expect(new TextDecoder().decode(entries['pkg/__init__.py'])).toBe('X = 1\n');
});

it('marks exercises that have Python, so boot can preload it', () => {
  const pub = mkdtempSync(join(tmpdir(), 'simlab-'));
  mkdirSync(join(pub, 'exercises/a'), { recursive: true });
  mkdirSync(join(pub, 'exercises/b'), { recursive: true });
  writeFileSync(join(pub, 'exercises/a/exercise.md'), '---\ntitle: A\nscene: s.xml\n---\n');
  writeFileSync(join(pub, 'exercises/b/exercise.md'), '---\ntitle: B\nscene: s.xml\npython:\n  starter: main.py\n---\n');
  expect(writeExerciseIndex(pub)).toEqual([{ id: 'a', title: 'A' }, { id: 'b', title: 'B', python: true }]);
});
