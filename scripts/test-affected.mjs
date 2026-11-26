#!/usr/bin/env node
/**
 * Runs only the test suites a change can affect, from the files changed against a base
 * (default origin/master) plus uncommitted and untracked files:
 *   - packages/core/** or playground/robots/** (the robot models core's tests use)
 *       -> the core suite, plus the playground's quick check (every exercise compiles and steps);
 *   - other playground/**                     -> the playground suite;
 *   - anything else at the root (package.json, lock file, CI)  -> both suites.
 * Docs-only changes (*.md) run nothing. Browser tests stay manual: npm run test:e2e.
 *   node scripts/test-affected.mjs [--base <ref>] [--dry-run]
 */
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'origin/master';
const dryRun = args.includes('--dry-run');

const git = (...a) => spawnSync('git', a, { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
const changed = [...new Set([
  ...git('diff', '--name-only', `${base}...HEAD`),
  ...git('diff', '--name-only', 'HEAD'),
  ...git('ls-files', '--others', '--exclude-standard'),
])].filter((f) => !f.endsWith('.md') && !f.startsWith('docs/'));

const core = changed.some((f) => f.startsWith('packages/core/') || f.startsWith('playground/robots/'));
const playground = changed.some((f) => f.startsWith('playground/') && !f.startsWith('playground/robots/'));
const root = changed.some((f) => !f.startsWith('packages/') && !f.startsWith('playground/'));

const runs = [];
if (core || root) runs.push(['test', '-w', '@simlab/core']);
if (playground || root) runs.push(['test', '-w', '@simlab/playground']);
else if (core) runs.push(['run', 'test:quick', '-w', '@simlab/playground']);

console.log(`[test-affected] ${changed.length} changed files against ${base}: `
  + (runs.length ? runs.map((r) => `npm ${r.join(' ')}`).join(', then ') : 'nothing to test'));
if (dryRun) process.exit(0);
for (const run of runs) {
  const result = spawnSync('npm', run, { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
