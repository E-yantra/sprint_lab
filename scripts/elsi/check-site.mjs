#!/usr/bin/env node
/**
 * Builds the competition site (competition/) into a temporary folder and fails
 * if anything that must stay private is in it: grader code or data, reference
 * solutions, the arena generator, another theme's exercises or robots, Python
 * files, or links that would break once deployed. Run it before every deploy:
 *
 *   npm run check:competition            (or: node scripts/elsi/check-site.mjs [built-dir])
 *
 * With a folder argument it only checks that already-built site.
 */
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const given = process.argv[2];
const out = given ?? mkdtempSync(join(tmpdir(), 'elsi-site-'));

if (!given) {
  const r = spawnSync('npx', ['simlab', 'build', '--content', 'competition', '--out', out], { cwd: repo, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('check-site: the build failed');
    process.exit(1);
  }
}

/** Text that must never be in a published file. */
const FORBIDDEN_TEXT = [
  ['GRADER-v0.1.0', 'grader output markers (grader/)'],
  ['def grade(', 'grader code (grader/)'],
  ['Reference solution', 'a reference solution (grader/solutions/)'],
  ['without_red_zones', 'the arena generator (scripts/elsi/)'],
];
/** Paths that must never be published. */
const FORBIDDEN_PATH = [
  [/(^|\/)Grader\//, 'the graders'],
  [/line_distance\.bin$/, 'grader data'],
  [/elsi-solutions|grader\/solutions/, 'reference solutions'],
  [/make_arenas/, 'the arena generator'],
  [/\.py$/, 'a Python file'],
  [/^exercises\/(?!start\/|task[12]\/|index\.json$)/, 'another theme\'s exercise (Task 0 is hidden: docs/task0-hidden.md)'],
  [/^robots\/(?!spark\/|uno\/)/, 'another robot'],
];

const problems = [];
let files = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = relative(out, path).split('\\').join('/');
    const st = lstatSync(path);
    if (st.isSymbolicLink()) {
      problems.push(`${rel}: a link (it would break once deployed)`);
      continue;
    }
    if (st.isDirectory()) {
      walk(path);
      continue;
    }
    files += 1;
    for (const [re, what] of FORBIDDEN_PATH) if (re.test(rel)) problems.push(`${rel}: ${what}`);
    if (st.size < 8 * 1024 * 1024 && /\.(js|json|md|ino|cpp|h|txt|html|xml|py|mjs|css)$/.test(name)) {
      const text = readFileSync(path, 'utf8');
      for (const [needle, what] of FORBIDDEN_TEXT) if (text.includes(needle)) problems.push(`${rel}: contains ${what}`);
    }
  }
};
walk(out);

const index = JSON.parse(readFileSync(join(out, 'exercises', 'index.json'), 'utf8'));
const themes = [...new Set(index.map((e) => e.theme))];
const WANT = ['Start here', 'Task 1', 'Task 2'];   // Task 0 hidden (docs/task0-hidden.md)
if (JSON.stringify(themes) !== JSON.stringify(WANT)) problems.push(`exercises/index.json: themes ${JSON.stringify(themes)} (want ${JSON.stringify(WANT)})`);

if (!given) rmSync(out, { recursive: true, force: true });
if (problems.length) {
  console.error(`check-site: ${problems.length} problem(s) in the competition site:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-site: OK (${files} files, ${index.length} exercises in ${themes.join(' / ')}; no graders, solutions or generator)`);
