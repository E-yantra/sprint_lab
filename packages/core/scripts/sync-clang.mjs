/**
 * Downloads binji/wasm-clang (clang 8 + lld built for WebAssembly, Apache-2.0
 * with LLVM exceptions) into public/vendor/wasm-clang/, so C exercises
 * (Spark) compile in the participant's browser. ~60 MB, not in git.
 * Runs on npm install. The upstream files are not versioned, so each is
 * pinned by checksum: a changed upstream file is refused, not served.
 * Same list as CLANG_FILES in src/firmware/assets.ts.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'public', 'vendor', 'wasm-clang');
const BASE = 'https://binji.github.io/wasm-clang/';
const FILES = {
  'shared.js': '4de0be862bda1a7571c1f0632abe3c62c47a56e734cc6b703155805a4b160b1c',
  memfs: '2c72ee42bd9430029dda8c6bafc9f37143f6fe88d5f1ea950a70259ab748bcfe',
  'sysroot.tar': '2435a7b549af30c2be7ec249c405bc2e911ab0c6003012f0909ec3c131bff867',
  lld: '36419ed202011765222098d7701218378b67f634d50f0a4625059ae2c9860f48',
  clang: '2a466f0e990329d3230b869d04fc20803eae96a7feb3a3f6c93e25a77b8aed1d',
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

mkdirSync(target, { recursive: true });
let missing = 0;
for (const [name, sum] of Object.entries(FILES)) {
  const dest = join(target, name);
  if (existsSync(dest) && sha256(readFileSync(dest)) === sum) continue;
  try {
    const res = await fetch(BASE + name);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (sha256(bytes) !== sum) throw new Error('checksum mismatch (the upstream file changed)');
    writeFileSync(dest, bytes);
    console.log(`[sync-clang] downloaded ${name} (${(bytes.length / 1e6).toFixed(1)} MB)`);
  } catch (err) {
    missing += 1;
    console.warn(`[sync-clang] could not download ${name} (${err.message})`);
  }
}
if (missing) console.warn(`[sync-clang] ${missing} file(s) missing: C exercises cannot compile until the next npm install`);
else console.log('[sync-clang] wasm-clang is in public/vendor/wasm-clang/');
