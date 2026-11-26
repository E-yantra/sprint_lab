# Public Assets

## Overview
The app's own static files: brand images and vendored runtime files, plus
`sw.js`, the service worker that makes the app work offline. The content
(`exercises/`, `robots/`, `guides/`) comes from the content folder `simlab` is
given (the playground), served and built at the same site root.

`sw.js` is the only direct source file here. It caches every file the app
downloaded so a reload still works when venue Wi-Fi drops, serves pages
network-first with a 3 s fallback to cache, serves everything else cache-first,
and stamps every response with the cross-origin isolation headers Python needs
for `SharedArrayBuffer` (GitHub Pages cannot send them itself).

## Interface
- `sw.js` — service worker; `VERSION` is replaced at build time by `vite.config.ts`, and `CACHE` is `simlab-${VERSION}` `[sw.js:VERSION]`
- `withIsolation(res)` -> the same response with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` added `[sw.js:withIsolation]`
- `warm(urls)` — pre-fetches a list of URLs into the cache, skipping any already cached `[sw.js:warm]`
- `pageFromNetworkFirst(req)` — navigation requests: network first, cached copy on failure or after `PAGE_TIMEOUT_MS` `[sw.js:pageFromNetworkFirst]`
- `fromCacheFirst(req)` — non-navigation requests: cache first, then network `[sw.js:fromCacheFirst]`
- Lifecycle handlers: `install` (calls `skipWaiting`), `activate` (deletes stale `simlab-*` caches, calls `clients.claim`), `message` (handles `{type: 'warm', urls}`), `fetch` `[sw.js:activate]`
- Constants: `PAGE_TIMEOUT_MS = 3000`, `MATCH = { ignoreVary: true }`, `ISOLATION_HEADERS` `[sw.js:MATCH]`
- Subdirectories: `./exercises/README.md`, `./robots/README.md` (see below)

## Invariants
- Only `GET` requests to the service worker's own origin are intercepted; everything else falls through to the browser `[sw.js:fetch]`
- `withIsolation` returns opaque and opaqueredirect responses unchanged, because they cannot be rebuilt `[sw.js:withIsolation]`
- Cache matching uses `ignoreVary: true`, since honouring `Vary` makes module scripts miss the cache `[sw.js:MATCH]`
- Navigation requests match with `ignoreSearch: true`, so query strings do not split the page cache `[sw.js:pageFromNetworkFirst]`
- `activate` deletes every `simlab-*` cache whose key is not the current `CACHE`, so old and new deploys are never mixed `[sw.js:activate]`
- `warm` uses `Promise.allSettled`, so one failed URL does not abort the rest `[sw.js:warm]`
- `warm` skips URLs already in the cache, so a warm request does not re-download `[sw.js:warm]`
- `install` calls `skipWaiting()` so a new deploy takes over without waiting for tabs to close `[sw.js:install]`

## Side Effects
- Reads and writes the Cache Storage bucket `simlab-${VERSION}` `[sw.js:CACHE]`
- Deletes stale `simlab-*` cache buckets on activation `[sw.js:activate]`
- Issues network `fetch` calls for navigation and cache misses `[sw.js:fromCacheFirst]`
- Takes control of open clients via `self.clients.claim()` `[sw.js:activate]`
- Rewrites response headers on every intercepted response `[sw.js:withIsolation]`

## Subdirectories & Boundaries
- exercises: [./exercises/README.md](./exercises/README.md) - Exercise themes and their Python starters, scenes and task pages
- robots: [./robots/README.md](./robots/README.md) - Robot models, meshes, MJCF scenes and policy bundles
- brand: brand images only (`e-yugma-icon.png`, `e-yugma-logo.png`, `e-yugma-mark.png`), no contract file
- guides: guide content only (`forest-airport`), no contract file
- vendor: vendored runtime files (`mujoco`, `pyodide`, `python`, `ros`), no contract file

## Verification
- Run: `npm test` (vitest; the repo's `pretest` step regenerates the exercise index before the suite runs)
