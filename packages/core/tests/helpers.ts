import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { MainModule } from '../src/engine/mujoco';
import type { Sim } from '../src/engine/sim';
import { LoadError, loadExerciseFromUrl, type FetchBytes, type LoadedExercise } from '../src/exercise/loader';
import { parseExercise } from '../src/exercise/manifest';
import { Interfaces, type Registry } from '../src/ros/messages';
import { Session } from '../src/session';

/** The repo root: the nearest folder above the current one with packages/core (both packages' tests run from their own folder). */
function findRepo(): string {
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'packages', 'core', 'package.json'))) return dir;
    if (dirname(dir) === dir) throw new Error(`no packages/core above ${process.cwd()}`);
  }
}
const REPO = findRepo();
/** packages/core. */
const CORE = join(REPO, 'packages', 'core');
const PLAYGROUND = join(REPO, 'playground');

/** A path in the core package (packages/core): its public/, vendor/, scripts/, tests/... */
export const repoPath = (...parts: string[]): string => join(CORE, ...parts);

/**
 * Where the tests' exercises come from: the playground's for the playground tests (their vitest
 * config sets SIMLAB_EXERCISES), core's own fixtures (tests/fixtures/content/exercises) otherwise.
 */
const EXERCISES = process.env.SIMLAB_EXERCISES ?? join(CORE, 'tests', 'fixtures', 'content', 'exercises');

/** A path in the tests' exercises folder (see EXERCISES). */
export const exercisePath = (...parts: string[]): string => join(EXERCISES, ...parts);

/** A path in the playground package (its exercises/, robots/, docs/, scripts/, tests/...), for the playground's tests. */
export const playgroundPath = (...parts: string[]): string => join(PLAYGROUND, ...parts);

/** A path in the robot models (playground/robots): shared test assets for both packages. */
export const robotPath = (...parts: string[]): string => join(PLAYGROUND, 'robots', ...parts);

/** A dependency's folder (npm workspaces install it in the repo root's node_modules). */
export function dependencyPath(name: string, ...parts: string[]): string {
  for (let dir = CORE; ; dir = join(dir, '..')) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(candidate)) return join(candidate, ...parts);
    if (join(dir, '..') === dir) throw new Error(`${name} is not installed`);
  }
}

export const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

/** so101.xml + assets/*.stl from the vendored Menagerie copy, keyed by VFS path. */
export function so101Files(): Map<string, Uint8Array> {
  const dir = robotPath('so101');
  const files = new Map<string, Uint8Array>();
  files.set('so101.xml', new Uint8Array(readFileSync(join(dir, 'so101.xml'))));
  for (const name of readdirSync(join(dir, 'assets'))) {
    if (name.endsWith('.stl')) {
      files.set(`assets/${name}`, new Uint8Array(readFileSync(join(dir, 'assets', name))));
    }
  }
  return files;
}

/** A FetchBytes over an in-memory URL -> text/bytes map; records requested URLs. */
export function memoryFetch(site: Record<string, string | Uint8Array>): FetchBytes & { requested: string[] } {
  const requested: string[] = [];
  const fn = async (url: string) => {
    requested.push(url);
    const hit = site[url];
    if (hit === undefined) throw new LoadError(`Could not download ${url} (HTTP 404)`);
    return typeof hit === 'string' ? enc(hit) : hit;
  };
  return Object.assign(fn, { requested });
}

/** A LoadedExercise from an inline scene and front matter (without the --- lines). */
export function makeExercise(sceneXml: string, frontMatter = 'title: Test\nscene: scene.xml'): LoadedExercise {
  return {
    parsed: parseExercise(`---\n${frontMatter}\n---\n# Test\n`),
    files: new Map([['scene.xml', enc(sceneXml)]]),
    assetUrl: () => undefined,
  };
}

export const TEST_ORIGIN = 'http://sim.test/';

/** The site's folders as the tests serve them: exercises from EXERCISES, robots and guides from the playground, the rest from core's public/. */
function sitePath(pathname: string): string {
  const [, top, ...rest] = pathname.split('/');
  if (top === 'exercises') return join(EXERCISES, ...rest);
  if (top === 'robots' || top === 'guides') return join(PLAYGROUND, top, ...rest);
  return join(CORE, 'public', top ?? '', ...rest);
}

/** FetchBytes that serves the site (see sitePath) at TEST_ORIGIN. */
export const publicFetch: FetchBytes = async (url) => {
  const u = new URL(url);
  const path = sitePath(decodeURIComponent(u.pathname));
  if (u.origin !== new URL(TEST_ORIGIN).origin || !existsSync(path)) {
    throw new LoadError(`Could not download ${url} (HTTP 404)`);
  }
  return new Uint8Array(readFileSync(path));
};


let cachedInterfaces: Interfaces | undefined;
/** The generated Lyrical registry (public/vendor/ros/interfaces.json, written by `npm run index`). */
export function testInterfaces(): Interfaces {
  cachedInterfaces ??= new Interfaces(
    JSON.parse(readFileSync(repoPath('public/vendor/ros/interfaces.json'), 'utf8')) as Registry,
  );
  return cachedInterfaces;
}

/** One rendered frame at 60 fps. */
export const FRAME = 1 / 60;

/** Compile an exercise (from EXERCISES) and return its Sim. */
export async function openExercise(mj: MainModule, id: string): Promise<Sim> {
  return new Session(mj).activate(await loadExerciseFromUrl(`${TEST_ORIGIN}exercises/${id}/`, publicFetch)).sim;
}

/** Advance the sim frame by frame for `seconds` of wall time, calling `each` after every frame. */
export function stepFor(sim: Sim, seconds: number, each: () => void = () => undefined): void {
  for (let t = 0; t < seconds - 1e-9; t += FRAME) {
    sim.advance(FRAME, Infinity);
    each();
  }
}

/** An in-memory Storage (localStorage stand-in) that exposes its map. */
export function memoryStorage(initial: Record<string, string> = {}): Storage & { map: Map<string, string> } {
  const map = new Map(Object.entries(initial));
  return {
    map,
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => map.clear(),
  };
}

/** The wrapper scene every Microduck exercise uses: training's 0.005 s timestep around Pollen's scene.xml. */
export const DUCK_WRAPPER = `<mujoco model="microduck">
  <option timestep="0.005"/>
  <include file="microduck_scene.xml"/>
</mujoco>
`;

/** The Microduck scene as an exercise mounts it, from playground/robots/microduck (meshes as assets/files.json lists them; run `npm run index` first). */
export function duckFiles(): Map<string, Uint8Array> {
  const dir = robotPath('microduck');
  const files = new Map<string, Uint8Array>([['scene.xml', enc(DUCK_WRAPPER)]]);
  files.set('microduck_scene.xml', new Uint8Array(readFileSync(join(dir, 'scene.xml'))));
  files.set('robot_allcollisions.xml', new Uint8Array(readFileSync(join(dir, 'robot_allcollisions.xml'))));
  const listed = JSON.parse(readFileSync(join(dir, 'assets/files.json'), 'utf8')) as string[];
  for (const name of listed) {
    const raw = name.replace(/\.gz$/, '');
    files.set(`assets/${raw}`, new Uint8Array(readFileSync(join(dir, 'assets', raw))));
  }
  return files;
}
