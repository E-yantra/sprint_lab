/**
 * Compiles a board program (an Arduino sketch, C++ and C) to WebAssembly in
 * the browser with binji's wasm-clang (clang 8 + lld, public/vendor/wasm-clang/).
 * The build itself is compile.ts (shared with the Node tests); the board's
 * runtime (public/vendor/firmware/<board>.json) is compiled once per worker.
 */
import { FirmwareCompiler, type ClangApi } from './compile';
import { cleanLog } from './protocol';

export type ToCompiler =
  | { type: 'load'; clangBase: string }
  | { type: 'build'; id: number; runtimeUrl: string; files: Record<string, string> };
export type FromCompiler =
  | { type: 'loaded' }
  | { type: 'load-failed'; message: string }
  | { type: 'built'; id: number; wasm: Uint8Array; log: string; style: string; ms: number }
  | { type: 'failed'; id: number; log: string; message: string };

interface WasmClangApi {
  ready: Promise<void>;
  memfs: { addDirectory(path: string): void; addFile(path: string, contents: string | Uint8Array): void; getFileContents(path: string): Uint8Array };
  clangFilename: string;
  lldFilename: string;
  clangCommonArgs: string[];
  getModule(name: string): Promise<WebAssembly.Module>;
  run(module: WebAssembly.Module, ...args: string[]): Promise<unknown>;
}
type ApiClass = new (options: Record<string, unknown>) => WasmClangApi;

const ctx = self as unknown as { postMessage(m: FromCompiler, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<ToCompiler>) => void) | null };

let api: WasmClangApi | null = null;
let loading: Promise<WasmClangApi> | null = null;
let compiler: FirmwareCompiler | null = null;
let log = '';

async function loadApi(clangBase: string): Promise<WasmClangApi> {
  const res = await fetch(`${clangBase}shared.js`);
  if (!res.ok) throw new Error(`could not download ${clangBase}shared.js (HTTP ${res.status})`);
  // shared.js is a classic script that declares `API`; module workers have no importScripts.
  const API = new Function(`${await res.text()}\n;return API;`)() as ApiClass;
  const instance = new API({
    readBuffer: async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`could not download ${url} (HTTP ${r.status})`);
      return r.arrayBuffer();
    },
    compileStreaming: async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`could not download ${url} (HTTP ${r.status})`);
      return WebAssembly.compile(await r.arrayBuffer());
    },
    // Keep the compiler's diagnostics; drop the driver's own "> clang …" lines.
    hostWrite: (s: string) => {
      const t = s.replace(/\x1b\[[0-9;]*m/g, '');
      if (!t.startsWith('> ') && !/^\s*done\.\s*$/.test(t)) log += t;
    },
    showTiming: false,
    clang: `${clangBase}clang`,
    lld: `${clangBase}lld`,
    sysroot: `${clangBase}sysroot.tar`,
    memfs: `${clangBase}memfs`,
  });
  await instance.ready;
  return instance;
}

async function build(runtimeUrl: string, files: Record<string, string>) {
  if (!api) throw new Error('the compiler is not loaded');
  compiler ??= new FirmwareCompiler(api as ClangApi, () => log);
  const c = compiler;
  await c.loadRuntime(runtimeUrl, async () => {
    const res = await fetch(runtimeUrl);
    if (!res.ok) throw new Error(`could not download the board runtime ${runtimeUrl} (HTTP ${res.status})`);
    return (await res.json()) as Record<string, string>;
  });
  log = '';   // the runtime's own output is not the participant's
  return c.build(files);
}

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'load') {
    loading ??= loadApi(m.clangBase);
    loading.then((a) => {
      api = a;
      ctx.postMessage({ type: 'loaded' });
    }, (err: unknown) => {
      loading = null;
      ctx.postMessage({ type: 'load-failed', message: err instanceof Error ? err.message : String(err) });
    });
    return;
  }
  const t0 = performance.now();
  log = '';
  build(m.runtimeUrl, m.files).then(({ wasm, style }) => {
    ctx.postMessage({ type: 'built', id: m.id, wasm, style, log: cleanLog(log, compiler!.folder), ms: performance.now() - t0 }, [wasm.buffer]);
  }, (err: unknown) => {
    // A failed compile can leave the in-memory file system half-written: start the next build in a fresh folder.
    ctx.postMessage({ type: 'failed', id: m.id, log: cleanLog(log, compiler?.folder ?? 'p0'), message: err instanceof Error ? err.message : String(err) });
  });
};
