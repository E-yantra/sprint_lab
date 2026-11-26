/**
 * Turns an exercise source (a URL folder, or dropped files / a zip) into
 * { parsed exercise, file map for MuJoCo's VFS, asset URL resolver }.
 * Knows nothing about MuJoCo.
 */
import { gunzipSync, unzipSync } from 'fflate';
import { bareSceneManifest, ExerciseError, parseExercise, type ParsedExercise } from './manifest';
import { normalizePath } from './paths';

export type FetchBytes = (url: string) => Promise<Uint8Array>;

export interface LoadedExercise {
  parsed: ParsedExercise;
  files: Map<string, Uint8Array>;
  /** URL for a path relative to the exercise (images and links in the Markdown). */
  assetUrl(path: string): string | undefined;
}

/** Download progress: files fetched so far, files to fetch, bytes received. */
export interface LoadProgress {
  done: number;
  total: number;
  bytes: number;
}
export type OnProgress = (progress: LoadProgress) => void;

export class LoadError extends Error {
  override name = 'LoadError';
}

/** Read a response body, reporting the running byte count as chunks arrive. */
export async function readWithProgress(res: Response, onBytes: (received: number) => void): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onBytes(received);
  }
  const out = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** fetch() that throws a LoadError naming the URL; `onBytes` reports bytes as they arrive. */
export async function httpFetchBytes(url: string, onBytes?: (received: number) => void): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new LoadError(`Could not download ${url} (network error)`);
  }
  if (!res.ok) throw new LoadError(`Could not download ${url} (HTTP ${res.status})`);
  return onBytes ? readWithProgress(res, onBytes) : new Uint8Array(await res.arrayBuffer());
}

/**
 * Where an opened .zip or folder acts as if it were published (relative to
 * the app): as deep as a theme/exercise folder, so the `../../../robots/…`
 * paths of a copied exercise reach the app's shared robots. A `../` path not
 * found there is tried one folder up as well: exercises copied before the
 * theme folders were one level shallower (`../../robots/…`).
 */
export const DROPPED_EXERCISE_PATH = 'exercises/opened/dropped/';

/** An exercise folder (01-meet-your-tidy-bot), or one inside a theme folder (pacbot/2a-maze-navigation). */
export function isValidExerciseId(id: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{0,63}(\/[a-z0-9][a-z0-9_-]{0,63})?$/i.test(id);
}

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/**
 * Unzip a .gz download (meshes are published gzipped, see build-index). Some
 * servers (e.g. vite preview) send .gz files with Content-Encoding: gzip, so
 * the browser has already unzipped them: only bytes that start with the gzip
 * signature are unzipped here.
 */
function resolveUrl(base: string, path: string): string | undefined {
  try {
    return new URL(path, base).href;
  } catch {
    return undefined;
  }
}

function unzipIfGz(bytes: Uint8Array, url: string, gunzip: boolean): Uint8Array {
  if (!gunzip || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  try {
    return gunzipSync(bytes);
  } catch {
    throw new LoadError(`${url} is not a valid .gz file`);
  }
}

export async function loadExerciseFromUrl(
  exerciseUrl: string,
  fetchBytes: FetchBytes,
  onProgress?: OnProgress,
): Promise<LoadedExercise> {
  const base = exerciseUrl.endsWith('/') ? exerciseUrl : `${exerciseUrl}/`;
  const parsed = parseExercise(decode(await fetchBytes(new URL('exercise.md', base).href)));
  const files = await gatherFiles(parsed, base, fetchBytes, new Map(), onProgress);
  return { parsed, files, assetUrl: (path) => resolveUrl(base, path) };
}

interface Download {
  vfsPath: string;
  url: string;
  /** Tried when `url` fails (a dropped exercise's path at the older, shallower depth). */
  legacyUrl: string | null;
  gunzip: boolean;
}

/** Fetch `url`; when that fails and there is a `legacyUrl`, try it, else report the first failure. */
async function fetchWithLegacy(fetchBytes: FetchBytes, url: string, legacyUrl: string | null): Promise<{ bytes: Uint8Array; url: string }> {
  try {
    return { bytes: await fetchBytes(url), url };
  } catch (err) {
    if (legacyUrl === null) throw err;
    try {
      return { bytes: await fetchBytes(legacyUrl), url: legacyUrl };
    } catch {
      throw err;
    }
  }
}

/**
 * Build the VFS file map: start from `local` (dropped files), then add every
 * `files` entry (and the scene) not already provided, taking it from `local`
 * if its source path is there, else fetching it relative to `base`.
 *
 * Folder listings (files.json) are read first, so the number of downloads is
 * known before the first one starts and progress never jumps backwards.
 *
 * `legacyBase`, for a dropped exercise: a `../` source missing from `base` is
 * tried from there too (see DROPPED_EXERCISE_PATH).
 */
async function gatherFiles(
  parsed: ParsedExercise,
  base: string,
  fetchBytes: FetchBytes,
  local: Map<string, Uint8Array>,
  onProgress?: OnProgress,
  legacyBase?: string,
): Promise<Map<string, Uint8Array>> {
  const legacy = (src: string) => (legacyBase !== undefined && src.startsWith('../') ? new URL(src, legacyBase).href : null);
  const { manifest, lineOf } = parsed;
  const files = new Map(local);
  const listing: Record<string, string> = { ...manifest.files };
  if (!Object.keys(listing).some((k) => normalizePath(k) === manifest.scene)) {
    listing[manifest.scene] = manifest.scene;
  }
  // The exercise's program files travel with it (the editor opens the starter).
  const program = [manifest.python?.starter, ...(manifest.python?.files ?? []),
    manifest.firmware?.starter, ...(manifest.firmware?.files ?? []), manifest.firmware?.arena];
  for (const path of program) {
    if (path && !Object.keys(listing).some((k) => normalizePath(k) === path)) listing[path] = path;
  }

  const downloads: Download[] = [];
  const listings: Promise<void>[] = [];
  for (const [key, src] of Object.entries(listing)) {
    const vfsPath = normalizePath(key);
    if (vfsPath === null) {
      throw new ExerciseError(`files: "${key}" must be a relative path inside the exercise`, lineOf(`files.${key}`));
    }
    const localSrc = normalizePath(src);
    if (key.endsWith('/')) {
      if ([...files.keys()].some((p) => p.startsWith(`${vfsPath}/`))) continue;
      const localPrefix = localSrc === null ? null : `${localSrc}/`;
      const fromLocal = localPrefix === null ? [] : [...local.keys()].filter((p) => p.startsWith(localPrefix));
      if (fromLocal.length > 0) {
        for (const p of fromLocal) files.set(`${vfsPath}/${p.slice(localPrefix!.length)}`, local.get(p)!);
        continue;
      }
      const dirSrc = src.endsWith('/') ? src : `${src}/`;
      listings.push((async () => {
        const legacyDir = legacy(dirSrc);
        const listed = await fetchWithLegacy(
          fetchBytes,
          new URL('files.json', new URL(dirSrc, base)).href,
          legacyDir === null ? null : new URL('files.json', legacyDir).href,
        );
        const listingUrl = listed.url;
        const dirUrl = new URL('./', listingUrl).href;
        const names: unknown = JSON.parse(decode(listed.bytes));
        if (!Array.isArray(names) || !names.every((n) => typeof n === 'string')) {
          throw new LoadError(`${listingUrl} files.json must be a list of file names`);
        }
        for (const name of names as string[]) {
          const gz = name.endsWith('.gz');
          downloads.push({ vfsPath: `${vfsPath}/${gz ? name.slice(0, -3) : name}`, url: new URL(name, dirUrl).href, legacyUrl: null, gunzip: gz });
        }
      })());
    } else {
      if (files.has(vfsPath)) continue;
      const fromLocal = localSrc === null ? undefined : local.get(localSrc);
      if (fromLocal) {
        files.set(vfsPath, fromLocal);
        continue;
      }
      downloads.push({ vfsPath, url: new URL(src, base).href, legacyUrl: legacy(src), gunzip: src.endsWith('.gz') && !vfsPath.endsWith('.gz') });
    }
  }
  await Promise.all(listings);

  const progress: LoadProgress = { done: 0, total: downloads.length, bytes: 0 };
  onProgress?.({ ...progress });
  await Promise.all(downloads.map(async ({ vfsPath, url, legacyUrl, gunzip }) => {
    const { bytes: raw } = await fetchWithLegacy(fetchBytes, url, legacyUrl);
    progress.done += 1;
    progress.bytes += raw.length;
    onProgress?.({ ...progress });
    files.set(vfsPath, unzipIfGz(raw, url, gunzip));
  }));
  return files;
}

const IGNORED = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)(\/|$)/;

/** Clean dropped paths: separators, junk, escapes, and a single wrapping folder. */
export function normalizeEntries(raw: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const [path, bytes] of raw) {
    const slashed = path.replace(/\\/g, '/');
    if (slashed.endsWith('/') || IGNORED.test(slashed)) continue;
    const normal = normalizePath(slashed);
    if (normal === null) {
      throw new LoadError(`"${path}" points outside the dropped folder; use paths relative to the folder`);
    }
    out.set(normal, bytes);
  }
  const keys = [...out.keys()];
  const tops = new Set(keys.map((k) => k.split('/')[0]));
  if (tops.size === 1 && keys.every((k) => k.includes('/'))) {
    const [top] = tops;
    return new Map(keys.map((k) => [k.slice(top.length + 1), out.get(k)!]));
  }
  return out;
}

export interface DropOptions {
  /** Shown as the title when there is no exercise.md (folder or zip name). */
  name: string;
  /** Where a dropped exercise "lives" for resolving files it does not include. */
  appExerciseUrl: string;
  fetchBytes: FetchBytes;
  makeObjectUrl(path: string, bytes: Uint8Array): string;
  onProgress?: OnProgress;
}

export async function loadExerciseFromEntries(
  raw: Map<string, Uint8Array>,
  opts: DropOptions,
): Promise<LoadedExercise> {
  const entries = normalizeEntries(raw);
  const objectUrls = new Map<string, string>();
  const assetUrl = (path: string) => {
    const normal = normalizePath(path);
    const bytes = normal === null ? undefined : entries.get(normal);
    if (normal !== null && bytes) {
      if (!objectUrls.has(normal)) objectUrls.set(normal, opts.makeObjectUrl(normal, bytes));
      return objectUrls.get(normal);
    }
    return resolveUrl(opts.appExerciseUrl, path);
  };

  const md = entries.get('exercise.md');
  if (md) {
    const parsed = parseExercise(decode(md));
    const files = await gatherFiles(
      parsed, opts.appExerciseUrl, opts.fetchBytes, entries, opts.onProgress, new URL('../', opts.appExerciseUrl).href,
    );
    return { parsed, files, assetUrl };
  }
  const scene = pickScene(entries);
  return {
    parsed: { manifest: bareSceneManifest(scene, opts.name), body: '', lineOf: () => undefined },
    files: entries,
    assetUrl,
  };
}

function pickScene(entries: Map<string, Uint8Array>): string {
  if (entries.has('scene.xml')) return 'scene.xml';
  const top = [...entries.keys()].filter((k) => !k.includes('/') && k.toLowerCase().endsWith('.xml')).sort();
  if (top.length === 1) return top[0];
  if (top.length === 0) {
    throw new LoadError('No scene found: the drop needs exercise.md, scene.xml, or one .xml file at the top level');
  }
  throw new LoadError(
    `Several .xml files at the top level (${top.join(', ')}); name the main one scene.xml or add an exercise.md`,
  );
}

export function unzipEntries(zip: Uint8Array): Map<string, Uint8Array> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip);
  } catch {
    throw new LoadError('That file is not a readable .zip archive');
  }
  return new Map(Object.entries(files));
}
