import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { repoPath } from '../helpers';

type Listener = (event: unknown) => void;
interface FakeRequest { method: string; url: string; mode: string }

function loadServiceWorker(network: (url: string) => Promise<Response>) {
  const listeners: Record<string, Listener> = {};
  const store = new Map<string, Response>();
  const key = (req: FakeRequest | string) => (typeof req === 'string' ? req : req.url);
  const cache = {
    match: async (req: FakeRequest | string) => store.get(key(req))?.clone(),
    put: async (req: FakeRequest | string, res: Response) => { store.set(key(req), res); },
  };
  const self = {
    addEventListener: (type: string, fn: Listener) => { listeners[type] = fn; },
    location: { origin: 'https://lab.test' },
    skipWaiting: () => undefined,
    clients: { claim: async () => undefined },
  };
  const caches = { open: async () => cache, keys: async () => [], delete: async () => true };
  new Function('self', 'caches', 'fetch', readFileSync(repoPath('public/sw.js'), 'utf8'))(
    self, caches, (req: FakeRequest | string) => network(key(req)),
  );
  return { listeners, store };
}

async function serve(listeners: Record<string, Listener>, mode: string): Promise<Response> {
  let responded: Promise<Response> | undefined;
  listeners.fetch({ request: { method: 'GET', url: 'https://lab.test/app/x', mode }, respondWith: (p: Promise<Response>) => { responded = p; } });
  return responded!;
}

it('adds the cross-origin isolation headers to pages and files, keeping the rest of the response', async () => {
  const { listeners } = loadServiceWorker(async () => new Response('body', { status: 200, headers: { 'content-type': 'text/html' } }));
  for (const mode of ['navigate', 'cors']) {
    const res = await serve(listeners, mode);
    expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(res.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
    expect(res.headers.get('content-type')).toBe('text/html');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('body');
  }
});

it('adds the headers to responses served from the offline cache too', async () => {
  let online = true;
  const { listeners } = loadServiceWorker(async () => {
    if (!online) throw new TypeError('offline');
    return new Response('cached body');
  });
  await (await serve(listeners, 'cors')).text(); // fills the cache
  online = false;
  const res = await serve(listeners, 'cors');
  expect(res.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
  expect(await res.text()).toBe('cached body');
});
