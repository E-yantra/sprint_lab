/**
 * Packs python/ (our rclpy and the simlab helpers) into
 * public/vendor/python/simlab.zip, which the Python worker unpacks at boot.
 * Run by `npm run index` (before dev, build and test).
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { coreDir } from './paths.mjs';
import { zipSync } from 'fflate';

/** Zip every .py file under sourceDir (paths relative to it); returns the paths. */
export function packPython(sourceDir, outFile) {
  const files = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === '__pycache__' || name.startsWith('.')) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.py')) files[relative(sourceDir, path).split('\\').join('/')] = new Uint8Array(readFileSync(path));
    }
  };
  walk(sourceDir);
  mkdirSync(dirname(outFile), { recursive: true });
  // A fixed date keeps the zip identical between builds of the same sources.
  writeFileSync(outFile, zipSync(files, { mtime: new Date('2026-01-01T00:00:00Z') }));
  return Object.keys(files);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = packPython(join(coreDir, 'python'), join(coreDir, 'public', 'vendor', 'python', 'simlab.zip'));
  console.log(`[pack-python] ${files.length} files in public/vendor/python/simlab.zip`);
}
