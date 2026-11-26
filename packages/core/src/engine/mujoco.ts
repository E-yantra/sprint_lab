/**
 * MuJoCo WASM access: load the module once, compile scenes from an in-memory
 * file map, and read object names safely.
 */
import loadMujoco from '@mujoco/mujoco';
import type { MainModule, MjData, MjModel } from '@mujoco/mujoco';
import { normalizePath } from '../exercise/paths';

export type { MainModule, MjData, MjModel };

let modulePromise: Promise<MainModule> | null = null;

/** Above 0 while a compile that may run out of memory, and is then retried, runs. */
let quietMemory = 0;

/** Emscripten's error printer: the console, minus the out-of-memory line of a retried compile. */
function printErr(text: string): void {
  if (quietMemory > 0 && text.startsWith('Cannot enlarge memory')) return;
  console.error(text);
}

/**
 * Run `fn` with Emscripten's "Cannot enlarge memory…" line kept out of the
 * console: for a compile the caller retries when it runs out of memory.
 */
export function withoutMemoryMessages<T>(fn: () => T): T {
  quietMemory += 1;
  try {
    return fn();
  } finally {
    quietMemory -= 1;
  }
}

/**
 * Load the MuJoCo module once. In the browser pass the URL of the folder that
 * holds mujoco.wasm (ending in '/'); in Node omit it. Pass `wasmBinary` when
 * the app has already downloaded mujoco.wasm itself (to show progress).
 */
export function loadMujocoOnce(wasmBase?: string, wasmBinary?: Uint8Array): Promise<MainModule> {
  const options: Record<string, unknown> = { printErr };
  if (wasmBase) options.locateFile = (path: string) => wasmBase + path;
  if (wasmBinary) options.wasmBinary = wasmBinary;
  modulePromise ??= loadMujoco(options);
  return modulePromise;
}

export class SceneError extends Error {
  override name = 'SceneError';
}

/** "MuJoCo Error: Loading error: XML Error: ..." -> "XML Error: ..." */
export function cleanMujocoMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^MuJoCo Error:\s*/, '').replace(/^Loading error:\s*/, '').trim();
}

let sceneCounter = 0;

/**
 * Compile `scenePath` with every file in `files` mounted at its key.
 *
 * Files go into a temporary folder in Emscripten's in-memory FS rather than
 * MjVFS: MjVFS.addBuffer copies byte by byte through Embind (~9 s for the
 * SO-101's 18 MB of meshes), FS.writeFile is a memcpy (~50 ms).
 */
export function compileScene(
  mj: MainModule,
  files: Map<string, Uint8Array>,
  scenePath: string,
): MjModel {
  if (!files.has(scenePath)) {
    throw new SceneError(`Scene file "${scenePath}" is not among the loaded files`);
  }
  for (const path of files.keys()) {
    if (normalizePath(path) !== path) throw new SceneError(`File path "${path}" must be relative and inside the scene folder`);
  }
  sceneCounter += 1;
  const root = `/mjscene-${sceneCounter}`;
  try {
    mj.FS.mkdirTree(root, 0o777);
    for (const [path, bytes] of files) {
      const slash = path.lastIndexOf('/');
      if (slash > 0) mj.FS.mkdirTree(`${root}/${path.slice(0, slash)}`, 0o777);
      mj.FS.writeFile(`${root}/${path}`, bytes);
    }
    return mj.MjModel.from_xml_path(`${root}/${scenePath}`);
  } catch (err) {
    throw new SceneError(cleanMujocoMessage(err).split(`${root}/`).join(''));
  } finally {
    // The compiled model owns its data; free the copies (~18 MB for the SO-101).
    removeTree(mj, root);
  }
}

function removeTree(mj: MainModule, dir: string): void {
  if (!mj.FS.analyzePath(dir, false).exists) return;
  for (const name of mj.FS.readdir(dir)) {
    if (name === '.' || name === '..') continue;
    const path = `${dir}/${name}`;
    if (mj.FS.isDir(mj.FS.stat(path, false).mode)) removeTree(mj, path);
    else mj.FS.unlink(path);
  }
  mj.FS.rmdir(dir);
}

const decoder = new TextDecoder();

/**
 * Read a NUL-terminated name from model.names. Use this instead of
 * mj_id2name, which returns garbage ("emsc") for unnamed objects in 3.14.
 */
export function readName(model: MjModel, adr: number): string {
  const names = model.names as Int8Array;
  let end = adr;
  while (end < names.length && names[end] !== 0) end += 1;
  return decoder.decode(new Uint8Array(names.buffer, names.byteOffset + adr, end - adr));
}
