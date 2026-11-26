/**
 * binji's wasm-clang (public/vendor/wasm-clang/, from `npm install`) in Node,
 * with the board runtime packed the way the browser gets it, so tests build
 * programs exactly as the compile worker does.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FirmwareCompiler, type ClangApi } from '../../src/firmware/compile';
// @ts-expect-error plain .mjs build script without type declarations
import { packFirmware } from '../../scripts/pack-firmware.mjs';

const core = join(import.meta.dirname, '../..');
const clangDir = join(core, 'public/vendor/wasm-clang');

export const clangAvailable = existsSync(join(clangDir, 'clang'));

/** A compiler with the board's runtime compiled, and the text it has written so far. */
export async function nodeCompiler(board = 'spark'): Promise<{ compiler: FirmwareCompiler; log: () => string }> {
  let log = '';
  const API = new Function(`${readFileSync(join(clangDir, 'shared.js'), 'utf8')}\n;return API;`)() as new (o: Record<string, unknown>) => ClangApi & { ready: Promise<void> };
  const file = (name: string) => readFileSync(join(clangDir, name.replace(/^.*\//, '')));
  const api = new API({
    readBuffer: async (url: string) => {
      const b = file(url);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    },
    compileStreaming: async (url: string) => WebAssembly.compile(file(url)),
    hostWrite: (s: string) => {
      const t = s.replace(/\x1b\[[0-9;]*m/g, '');
      if (!t.startsWith('> ') && !/^\s*done\.\s*$/.test(t)) log += t;
    },
    showTiming: false,
    clang: 'clang',
    lld: 'lld',
    sysroot: 'sysroot.tar',
    memfs: 'memfs',
  });
  await api.ready;
  const compiler = new FirmwareCompiler(api, () => log);
  await compiler.loadRuntime(board, packFirmware(join(core, 'firmware', board)));
  return { compiler, log: () => log };
}
