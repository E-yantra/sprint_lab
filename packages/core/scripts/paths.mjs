/** Where core is, where the content is, and where npm installed a dependency. */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** packages/core. */
export const coreDir = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The content folder (exercises/, robots/, guides/, ros-interfaces/): the argument, else
 * SIMLAB_CONTENT, else null. Relative paths are taken from the current folder.
 */
export function contentDir(arg) {
  const dir = arg ?? process.env.SIMLAB_CONTENT;
  return dir ? resolve(dir) : null;
}

/** A dependency's folder: npm workspaces install it in the nearest node_modules above core (usually the repo root's). */
export function dependencyDir(name) {
  for (let dir = coreDir; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(candidate)) return candidate;
    if (dirname(dir) === dir) return null;
  }
}
