/**
 * Packs each board's firmware runtime (firmware/<board>/: the emulated MCU and
 * the board's chips in C, the Arduino core and the kit's libraries in C++, and
 * build.json, which lists what to compile, with the libraries' licence
 * notices, which go wherever the sources go) into
 * public/vendor/firmware/<board>.json ({ "fw/include/x.h": text, ... }), which
 * the in-browser compiler writes into its file system. Run by `npm run index`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { coreDir } from './paths.mjs';

/** { 'fw/<path>': text } for every source, header, build.json and library licence (license*.txt, NOTICE.md) under boardDir. */
export function packFirmware(boardDir) {
  const files = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(c|h|cpp|hpp)$/.test(name) || name === 'build.json' || /^license.*\.txt$|^NOTICE\.md$/i.test(name)) files[`fw/${relative(boardDir, path).split('\\').join('/')}`] = readFileSync(path, 'utf8');
    }
  };
  walk(boardDir);
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const source = join(coreDir, 'firmware');
  const out = join(coreDir, 'public', 'vendor', 'firmware');
  if (existsSync(source)) {
    for (const board of readdirSync(source).filter((n) => statSync(join(source, n)).isDirectory())) {
      const files = packFirmware(join(source, board));
      const dest = join(out, `${board}.json`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, JSON.stringify(files));
      console.log(`[pack-firmware] ${Object.keys(files).length} files in packages/core/public/vendor/firmware/${board}.json`);
    }
  }
}
