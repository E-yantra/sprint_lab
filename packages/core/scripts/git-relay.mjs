#!/usr/bin/env node
/**
 * The Git relay: browsers may not talk to github.com's Git servers directly (no CORS), so the
 * portal's GIT tab (isomorphic-git) sends clone/pull/push here and this forwards them to GitHub.
 * It forwards ONLY Git smart-HTTP requests for the competition's team repositories, passes the
 * student's Authorization header through untouched, and stores nothing.
 *
 *   PORT=8787 GIT_RELAY_ORG=eYantra-classroom GIT_RELAY_REPOS='es2_[A-Za-z0-9_-]+' node git-relay.mjs
 *
 * Serve it at <portal>/git-relay (same origin: no CORS needed), or elsewhere with
 * ALLOW_ORIGIN=https://portal.example and VITE_GIT_RELAY=https://relay.example when building the portal.
 * Request URL shape (isomorphic-git corsProxy): /git-relay/github.com/<org>/<repo>(.git)/info/refs?service=git-upload-pack
 */
import { createServer } from 'node:http';
import { request } from 'node:https';
import { pathToFileURL } from 'node:url';

const MAX_BODY = 100 * 1024 * 1024;
const FORWARD = ['authorization', 'content-type', 'accept', 'git-protocol', 'content-encoding'];
// Never WWW-Authenticate: the browser would open its own login dialog instead of letting Git sign in.
const BACK = ['content-type', 'cache-control', 'expires', 'pragma'];

export function relayRule(env = process.env) {
  const org = env.GIT_RELAY_ORG ?? 'eYantra-classroom';
  const repos = env.GIT_RELAY_REPOS ?? 'es2_[A-Za-z0-9_-]+';
  const esc = org.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^/github\\.com/${esc}/(${repos})(\\.git)?/(info/refs|git-upload-pack|git-receive-pack)$`);
}

/** Where a request goes on github.com, or null when the relay must refuse it. */
export function target(url, rule = relayRule()) {
  const u = new URL(url, 'http://relay');
  let path = u.pathname.replace(/^\/git-relay(?=\/)/, '');
  const m = rule.exec(path);
  if (!m) return null;
  if (m[3] === 'info/refs') {
    const service = u.searchParams.get('service');
    if (service !== 'git-upload-pack' && service !== 'git-receive-pack') return null;
    return `https://${path.slice(1)}?service=${service}`;
  }
  return `https://${path.slice(1)}`;
}

/** Node request handler (also mounted in Vite's dev/preview servers). Calls next() for other paths when given. */
export function handle(req, res, next, env = process.env) {
  if (!req.url?.startsWith('/git-relay/') && next) return next();
  const origin = env.ALLOW_ORIGIN;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, Git-Protocol, X-Http-Method-Override');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', BACK.join(', '));
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  const to = target(req.url ?? '', relayRule(env));
  if (!to || (req.method !== 'GET' && req.method !== 'POST')) {
    res.writeHead(403, { 'content-type': 'text/plain' }).end('This relay only forwards Git requests for the competition repositories.\n');
    return;
  }
  const headers = { 'user-agent': 'git/isomorphic-git (e-yugma relay)' };
  for (const h of FORWARD) if (req.headers[h]) headers[h] = req.headers[h];
  const upstream = request(to, { method: req.method, headers }, (up) => {
    const back = {};
    for (const h of BACK) if (up.headers[h]) back[h] = up.headers[h];
    res.writeHead(up.statusCode ?? 502, back);
    up.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
    res.end('GitHub could not be reached.\n');
  });
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY) {
      upstream.destroy();
      if (!res.headersSent) res.writeHead(413).end();
      req.destroy();
    }
  });
  req.pipe(upstream);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT ?? 8787);
  createServer((req, res) => handle(req, res, null)).listen(port, () => console.log(`git relay on :${port}, forwarding ${relayRule()}`));
}

