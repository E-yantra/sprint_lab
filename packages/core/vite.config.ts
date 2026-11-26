import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
// @ts-expect-error plain JS module without types
import { handle as gitRelay } from './scripts/git-relay.mjs';

const CORE = fileURLToPath(new URL('.', import.meta.url));
/** The content folder (`simlab --content`): exercises/, robots/ and guides/ appear at the site root. */
const CONTENT = process.env.SIMLAB_CONTENT;
/** Where the site is built (`simlab --out`); dist/ under core without simlab. */
const OUT = process.env.SIMLAB_OUT ?? join(CORE, 'dist');
const CONTENT_FOLDERS = ['exercises', 'robots', 'guides'];
const TYPES: Record<string, string> = {
  '.json': 'application/json', '.xml': 'application/xml', '.md': 'text/markdown; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8', '.yml': 'text/yaml; charset=utf-8', '.py': 'text/x-python; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.gz': 'application/gzip', '.onnx': 'application/octet-stream',
  '.stl': 'model/stl', '.obj': 'text/plain; charset=utf-8',
};

/**
 * Copy a folder, following links: a content folder may link to shared folders (competition/ links
 * into playground/), and a deployed site must hold the files themselves. (cpSync's dereference
 * does not follow links below the top folder.)
 */
function copyFollowingLinks(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const src = join(from, name);
    const dst = join(to, name);
    if (statSync(src).isDirectory()) copyFollowingLinks(src, dst);
    else copyFileSync(src, dst);
  }
}

/**
 * Serves the content folders at the site root in dev, and copies them into the built site, exactly
 * as when they sat in public/ (the URL layout, so every relative path in an exercise, is unchanged).
 */
function content(): Plugin {
  let outDir = OUT;
  return {
    name: 'simlab-content',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      if (!CONTENT) return;
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0]);
        const top = path.split('/')[1];
        if (!CONTENT_FOLDERS.includes(top)) return next();
        const file = normalize(join(CONTENT, path));
        if (!file.startsWith(normalize(CONTENT) + sep) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
        for (const [k, v] of Object.entries(ISOLATION)) res.setHeader(k, v);
        res.setHeader('Cache-Control', 'no-cache');
        createReadStream(file).pipe(res);
      });
    },
    writeBundle() {
      if (!CONTENT) return;
      for (const folder of CONTENT_FOLDERS) {
        const from = join(CONTENT, folder);
        if (existsSync(from)) copyFollowingLinks(from, join(outDir, folder));
      }
    },
  };
}

/** Stamp dist/sw.js with this build's id, so each deploy gets its own offline cache. */
function stampServiceWorker(): Plugin {
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    writeBundle(options) {
      const file = join(options.dir ?? 'dist', 'sw.js');
      if (!existsSync(file)) return;
      const build = process.env.GITHUB_SHA?.slice(0, 12) || Date.now().toString(36);
      writeFileSync(file, readFileSync(file, 'utf8').replace('__SIMLAB_BUILD__', build));
    },
  };
}

// Python needs a cross-origin-isolated page (SharedArrayBuffer). Dev and
// preview send the headers; production gets them from public/sw.js or the server.
const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

export default defineConfig({
  root: CORE,
  // Relative base: dist/ works from a GitHub Pages sub-path and a LAN server alike.
  base: './',
  build: { target: 'es2022', outDir: OUT, emptyOutDir: true },
  // The Emscripten glue has a Node-only `import('module')`; don't pre-bundle it.
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  plugins: [stampServiceWorker(), content(), {
    // The GIT tab's relay to github.com in dev and preview (production: scripts/git-relay.mjs on the server).
    name: 'git-relay',
    configureServer(server) { server.middlewares.use(gitRelay); },
    configurePreviewServer(server) { server.middlewares.use(gitRelay); },
  } as Plugin],
  server: { headers: ISOLATION },
  preview: { headers: ISOLATION },
  // The Python worker loads Pyodide with a dynamic import(): it must be an ES module worker.
  worker: { format: 'es' },
});
