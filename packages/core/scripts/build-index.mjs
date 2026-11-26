/**
 * Generates what a static server cannot provide:
 *  - playground/exercises/index.json: [{ id, title, theme?, python?, firmware? }] for the Explorer
 *  - files.json in every folder under playground/robots/ (file names, for
 *    `files:` entries that mount a whole folder, e.g. `assets/`)
 *  - gzipped copies of meshes (x.stl -> x.stl.gz), listed instead of the
 *    originals: GitHub Pages does not compress .stl, and the SO-101's 18 MB of
 *    meshes gzip to ~7 MB. The loader unzips anything fetched as .gz.
 *    Files a folder's .indexignore names are left out (kept on disk, not downloaded).
 * Runs before dev, build and test.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { contentDir } from './paths.mjs';
import { gzipSync } from 'fflate';
import { parse } from 'yaml';

const MESH = /\.(stl|obj|msh)$/i;

/** Write dir/name.gz unless an up-to-date copy exists. */
function gzipCopy(dir, name) {
  const src = join(dir, name);
  const dst = `${src}.gz`;
  if (existsSync(dst) && statSync(dst).mtimeMs >= statSync(src).mtimeMs) return;
  writeFileSync(dst, gzipSync(readFileSync(src), { level: 9 }));
}

const IGNORE_FILE = '.indexignore';

/** Matchers for dir/.indexignore: one glob per line (* and ?), # starts a comment. */
function ignoreRules(dir) {
  const path = join(dir, IGNORE_FILE);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n')
    .map((line) => line.replace(/#.*/, '').trim())
    .filter(Boolean)
    .map((glob) => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`));
}

export function writeAssetListings(publicDir) {
  const written = [];
  const walk = (dir) => {
    const names = readdirSync(dir).sort();
    const ignored = ignoreRules(dir);
    const sources = names.filter((n) => n !== 'files.json' && n !== IGNORE_FILE && !n.endsWith('.gz')
      && !ignored.some((rule) => rule.test(n)) && statSync(join(dir, n)).isFile());
    for (const n of sources) if (MESH.test(n)) gzipCopy(dir, n);
    const files = sources.map((n) => (MESH.test(n) ? `${n}.gz` : n)).sort();
    if (files.length > 0) {
      writeFileSync(join(dir, 'files.json'), `${JSON.stringify(files, null, 2)}\n`);
      written.push(join(dir, 'files.json'));
    }
    for (const n of names) if (statSync(join(dir, n)).isDirectory()) walk(join(dir, n));
  };
  const robots = join(publicDir, 'robots');
  if (existsSync(robots)) walk(robots);
  return written;
}

/** Same rule as each part of isValidExerciseId in src/exercise/loader.ts (the app refuses other ids). */
const VALID_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** A theme folder's theme.yaml: its display title (default: the folder name) and order (default: after the others). */
function readTheme(themeDir, name) {
  let data;
  try {
    data = parse(readFileSync(join(themeDir, 'theme.yaml'), 'utf8')) ?? {};
  } catch (err) {
    throw new Error(`exercises/${name}/theme.yaml: ${err.message}`);
  }
  return { title: typeof data.title === 'string' ? data.title : name, order: typeof data.order === 'number' ? data.order : Infinity };
}

/**
 * index.json lists every exercise: the ones in theme folders (a folder with a
 * theme.yaml; id theme/exercise, grouped under the theme's title), themes in
 * their order, then any exercise folders directly under exercises/.
 */
export function writeExerciseIndex(publicDir) {
  const dir = join(publicDir, 'exercises');
  const themes = [];
  const loose = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (!statSync(path).isDirectory()) continue;
    if (existsSync(join(path, 'theme.yaml'))) {
      checkId(name);
      const theme = readTheme(path, name);
      const entries = readdirSync(path).sort()
        .filter((sub) => existsSync(join(path, sub, 'exercise.md')))
        .map((sub) => readEntry(join(path, sub), `${name}/${checkId(sub)}`, theme.title));
      themes.push({ ...theme, name, entries });
    } else if (existsSync(join(path, 'exercise.md'))) {
      loose.push(readEntry(path, checkId(name)));
    }
  }
  themes.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const index = [...themes.flatMap((t) => t.entries), ...loose];
  writeFileSync(join(dir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  return index;
}

function checkId(name) {
  if (!VALID_ID.test(name)) {
    throw new Error(`exercise folder "${name}": rename it using only letters, digits, - and _ (it is part of the ?exercise= id)`);
  }
  return name;
}

/** One index.json entry: the exercise's title (its id if the front matter has none), and whether it has Python or C. */
function readEntry(folder, id, theme) {
  const text = readFileSync(join(folder, 'exercise.md'), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
  let title;
  let python = false;
  let firmware = false;
  try {
    const data = front ? parse(front) : undefined;
    title = data?.title;
    python = Boolean(data?.python);
    firmware = Boolean(data?.firmware);
  } catch {
    title = undefined; // invalid YAML: the app reports it with a line number when opened
  }
  return {
    id,
    title: typeof title === 'string' ? title : id,
    ...(theme ? { theme } : {}),
    ...(python ? { python: true } : {}),
    ...(firmware ? { firmware: true } : {}),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // `node scripts/build-index.mjs <content dir>`: the folder holding exercises/ and robots/.
  const content = contentDir(process.argv[2]);
  if (!content) throw new Error('build-index: name the content folder (argument or SIMLAB_CONTENT)');
  const listings = writeAssetListings(content);
  const index = writeExerciseIndex(content);
  console.log(`[build-index] ${index.length} exercises, ${listings.length} folder listings`);
}
