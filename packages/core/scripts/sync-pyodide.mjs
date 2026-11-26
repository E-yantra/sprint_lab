/**
 * Copies the pinned Pyodide (npm package `pyodide`) into public/vendor/pyodide/
 * and downloads the wheels its lock file names for the packages the exercises
 * import (numpy, and OpenCV for Hola the Explorer's camera tasks), so the app
 * serves Python itself (no CDN at runtime). Runs on npm install; skips a
 * download when the wheel is already there with the right checksum.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { coreDir, dependencyDir } from './paths.mjs';

const source = dependencyDir('pyodide') ?? join(coreDir, 'node_modules', 'pyodide');
const target = join(coreDir, 'public', 'vendor', 'pyodide');
// Same list as PYODIDE_FILES in src/python/assets.ts.
const FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

if (!existsSync(join(source, 'pyodide.mjs'))) {
  console.warn('[sync-pyodide] node_modules/pyodide not found, skipping');
  process.exit(0);
}
const { version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
mkdirSync(target, { recursive: true });
for (const f of FILES) copyFileSync(join(source, f), join(target, f));

// Same wheels as NUMPY_WHEEL and OPENCV_WHEEL in src/python/assets.ts.
const PACKAGES = ['numpy', 'opencv-python'];
const lock = JSON.parse(readFileSync(join(source, 'pyodide-lock.json'), 'utf8')).packages;
for (const name of PACKAGES) {
  const pkg = lock[name];
  const wheel = join(target, pkg.file_name);
  if (existsSync(wheel) && sha256(readFileSync(wheel)) === pkg.sha256) {
    console.log(`[sync-pyodide] Pyodide ${version} and ${pkg.file_name} are in public/vendor/pyodide/`);
    continue;
  }
  try {
    const res = await fetch(`https://cdn.jsdelivr.net/pyodide/v${version}/full/${pkg.file_name}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (sha256(bytes) !== pkg.sha256) throw new Error('checksum mismatch');
    writeFileSync(wheel, bytes);
    console.log(`[sync-pyodide] downloaded ${pkg.file_name} into public/vendor/pyodide/`);
  } catch (err) {
    console.warn(`[sync-pyodide] could not download ${pkg.file_name} (${err.message}); ${name} is unavailable until the next npm install`);
  }
}
