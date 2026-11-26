/**
 * Copies mujoco.wasm from node_modules into public/vendor/mujoco/ so the app
 * serves the engine itself (no CDN at runtime).
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { coreDir, dependencyDir } from './paths.mjs';

const source = join(dependencyDir('@mujoco/mujoco') ?? '', 'mujoco.wasm');
const targetDir = join(coreDir, 'public', 'vendor', 'mujoco');

if (!existsSync(source)) {
  console.warn('[sync-mujoco] node_modules/@mujoco/mujoco/mujoco.wasm not found, skipping');
  process.exit(0);
}
mkdirSync(targetDir, { recursive: true });
copyFileSync(source, join(targetDir, 'mujoco.wasm'));
console.log('[sync-mujoco] copied mujoco.wasm to public/vendor/mujoco/');
