#!/usr/bin/env node
/**
 * Builds and serves the simulator app with a content folder (exercises/, robots/, guides/,
 * ros-interfaces/) laid out at the site root, as one static site.
 *
 *   simlab index   --content <dir>                   generated listings, interfaces, Python bundle
 *   simlab dev     --content <dir> [--port N] [--host H]
 *   simlab build   --content <dir> [--out <dir>]     typecheck core, then build the site
 *   simlab preview [--out <dir>]   [--port N] [--host H]
 *
 * --out defaults to dist/ under the current folder.
 */
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { coreDir, contentDir, dependencyDir } from './paths.mjs';

const [command, ...rest] = process.argv.slice(2);
const opts = {};
for (let i = 0; i < rest.length; i += 1) {
  const m = /^--([a-z-]+)$/.exec(rest[i]);
  if (!m) fail(`unexpected argument: ${rest[i]}`);
  opts[m[1]] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true;
}

function fail(message) {
  console.error(`simlab: ${message}\nusage: simlab index|dev|build|preview --content <dir> [--out <dir>] [--port N] [--host H]`);
  process.exit(2);
}

function run(script, ...args) {
  const result = spawnSync(process.execPath, [join(coreDir, 'scripts', script), ...args], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function index(content) {
  run('build-index.mjs', content);
  run('gen-interfaces.mjs', content);
  run('pack-python.mjs');
  run('pack-firmware.mjs');
}

const content = contentDir(typeof opts.content === 'string' ? opts.content : undefined);
const out = resolve(typeof opts.out === 'string' ? opts.out : 'dist');
const server = { ...(opts.port ? { port: Number(opts.port), strictPort: true } : {}), ...(opts.host ? { host: opts.host } : {}) };
// vite.config.ts reads these.
if (content) process.env.SIMLAB_CONTENT = content;
process.env.SIMLAB_OUT = out;

if (command === 'index') {
  if (!content) fail('index needs --content');
  index(content);
} else if (command === 'dev' || command === 'build') {
  if (!content) fail(`${command} needs --content`);
  index(content);
  const vite = await import('vite');
  const configFile = join(coreDir, 'vite.config.ts');
  if (command === 'dev') {
    const dev = await vite.createServer({ configFile, root: coreDir, server });
    await dev.listen();
    dev.printUrls();
  } else {
    const tsc = spawnSync(process.execPath, [join(dependencyDir('typescript'), 'bin', 'tsc'), '--noEmit', '-p', coreDir], { stdio: 'inherit' });
    if (tsc.status !== 0) process.exit(tsc.status ?? 1);
    await vite.build({ configFile, root: coreDir });
  }
} else if (command === 'preview') {
  const vite = await import('vite');
  const preview = await vite.preview({ configFile: join(coreDir, 'vite.config.ts'), root: coreDir, preview: server });
  preview.printUrls();
} else {
  fail(command ? `unknown command: ${command}` : 'name a command');
}
