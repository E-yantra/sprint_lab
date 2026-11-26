/**
 * Offline cache for e-Yugma Playground.
 *
 * After the first visit, every file the app downloaded is kept on this
 * device, so a reload still works when venue Wi-Fi drops or crawls:
 *  - pages: network first (so new deploys arrive), falling back to the
 *    cached copy if the network fails or takes longer than 3 s;
 *  - everything else: served from the cache first.
 * Each deploy stamps its own VERSION (vite.config.ts), so a new deploy gets a
 * fresh cache and old and new files are never mixed.
 * Every response carries the cross-origin isolation headers Python needs
 * (SharedArrayBuffer); GitHub Pages cannot send them itself.
 */
const VERSION = '__SIMLAB_BUILD__';
const CACHE = `simlab-${VERSION}`;
const PAGE_TIMEOUT_MS = 3000;
// Servers send `Vary` (e.g. Accept-Encoding, Origin); the files never differ by
// those headers here, and honouring Vary makes module scripts miss the cache.
const MATCH = { ignoreVary: true };

const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** The same response with the isolation headers added (opaque responses cannot be rebuilt). */
function withIsolation(res) {
  if (res.type === 'opaque' || res.type === 'opaqueredirect' || res.status === 0) return res;
  const headers = new Headers(res.headers);
  for (const [name, value] of Object.entries(ISOLATION_HEADERS)) headers.set(name, value);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('simlab-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// The page sends the list of files it needs once its first exercise is open.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'warm' && Array.isArray(event.data.urls)) event.waitUntil(warm(event.data.urls));
});

async function warm(urls) {
  const cache = await caches.open(CACHE);
  await Promise.allSettled(urls.map(async (url) => {
    if (await cache.match(url, MATCH)) return;
    const res = await fetch(url); // normally answered by the HTTP cache: no new download
    if (res.ok) await cache.put(url, res);
  }));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((req.mode === 'navigate' ? pageFromNetworkFirst(req) : fromCacheFirst(req)).then(withIsolation));
});

async function pageFromNetworkFirst(req) {
  const cache = await caches.open(CACHE);
  const network = fetch(req).then(async (res) => {
    if (res.ok) await cache.put(req, res.clone());
    return res;
  });
  const cached = await cache.match(req, { ...MATCH, ignoreSearch: true });
  if (!cached) return network;
  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), PAGE_TIMEOUT_MS));
  return Promise.race([network.catch(() => cached), timeout]);
}

async function fromCacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, MATCH);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}
