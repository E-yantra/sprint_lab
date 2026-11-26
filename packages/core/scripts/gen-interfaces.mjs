/**
 * Generates public/vendor/ros/interfaces.json from core's vendor/ros-interfaces/ plus the
 * content's ros-interfaces/ (a theme's own packages), when the content has one.
 * Run by `simlab index` (before dev, build and test): `node scripts/gen-interfaces.mjs [<content dir>]`.
 */
import { join, resolve } from 'node:path';
import { coreDir, contentDir } from './paths.mjs';
import { writeInterfaces } from './rosidl.mjs';

const content = contentDir(process.argv[2]);
const registry = writeInterfaces(
  [join(coreDir, 'vendor', 'ros-interfaces'), ...(content ? [join(resolve(content), 'ros-interfaces')] : [])],
  join(coreDir, 'public', 'vendor', 'ros'),
);
console.log(`[gen-interfaces] ${Object.keys(registry.messages).length} messages, `
  + `${Object.keys(registry.services).length} services, ${Object.keys(registry.actions).length} actions`);
