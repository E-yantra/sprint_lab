/**
 * Building a board program the way the Arduino IDE does, with binji's
 * wasm-clang (clang 8 + lld for WebAssembly). Shared by the browser's compile
 * worker (cc-worker.ts) and the Node tests, so both build exactly alike.
 *
 *  - The board runtime (emulated MCU and chips in C, the Arduino core and the
 *    kit's libraries in C++) is described by the board's build.json and
 *    compiled once per compiler instance.
 *  - The participant's files: a sketch (.ino) gets what the Arduino IDE adds
 *    (`#include <Arduino.h>` and prototypes for its functions) with #line
 *    directives so errors point at its own lines; .cpp is C++, .c is C.
 *  - A program with its own `int main(` replaces the core's main()
 *    (register-level programs); otherwise main() runs setup() and loop().
 */

/** The part of binji's wasm-clang API (shared.js) a build uses. */
export interface ClangApi {
  memfs: { addDirectory(path: string): void; addFile(path: string, contents: string | Uint8Array): void; getFileContents(path: string): Uint8Array };
  clangFilename: string;
  lldFilename: string;
  clangCommonArgs: string[];
  getModule(name: string): Promise<WebAssembly.Module>;
  run(module: WebAssembly.Module, ...args: string[]): Promise<unknown>;
}

/** A board's build.json: its runtime sources and the include folders a program sees. */
export interface BoardBuild {
  /** Runtime sources (paths in the board folder): .c compiles as C, .cpp as C++. */
  sources: string[];
  /** The core's main() (setup()/loop()), left out when the program has its own main(). */
  main: string;
  /** Include folders for programs (the core and every library, like the IDE's library paths). */
  include: string[];
  /** Extra include folders for the runtime's own sources. */
  runtimeInclude: string[];
  /** Preprocessor definitions for every file, e.g. "F_CPU=16000000L". */
  defines: string[];
}

export const C_FLAGS = ['-std=gnu11', '-fno-common'];
/** The Arduino IDE's C++ dialect for AVR boards. */
// (-cc1 compiles C++ without exceptions unless -fcxx-exceptions is given, as the Arduino IDE's -fno-exceptions.)
export const CXX_FLAGS = ['-std=gnu++11', '-fno-rtti', '-fno-threadsafe-statics'];
const COMMON_FLAGS = ['-O1', '-Wall', '-Wno-unused-function', '-ffunction-sections', '-fdata-sections'];

/** The files a build compiles: C, C++ and sketches. Headers are only included. */
export const isSource = (name: string): boolean => /\.(c|cpp|ino)$/.test(name);
export const isCodeFile = (name: string): boolean => /\.(c|cpp|ino|h|hpp)$/.test(name);

/** Replace comments, strings and character literals by spaces, keeping line breaks and offsets. */
export function blankNonCode(src: string): string {
  let out = '';
  let i = 0;
  const n = src.length;
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      const end = src.indexOf('\n', i);
      const stop = end < 0 ? n : end;
      out += blank(src.slice(i, stop));
      i = stop;
    } else if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += blank(src.slice(i, stop));
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      const stop = Math.min(n, j + 1);
      out += c + blank(src.slice(i + 1, stop - 1)) + (stop - 1 > i ? src[stop - 1] : '');
      i = stop;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** Whether a program defines its own main() (register-level style). */
export function hasOwnMain(sources: Record<string, string>): boolean {
  return Object.entries(sources).some(([name, src]) => isSource(name) && /\bint\s+main\s*\(/.test(blankNonCode(src)));
}

const NOT_FUNCTIONS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'sizeof', 'else', 'do']);

export interface FunctionDef {
  name: string;
  /** The definition's header, e.g. "int readLine(unsigned int *v)", on one line. */
  header: string;
  /** Offset of the header's first character, and its line (1-based). */
  start: number;
  line: number;
}

/**
 * The functions a sketch defines at file scope, in order, as the Arduino IDE
 * finds them to write their prototypes. Class and struct bodies, namespaces
 * and initialisers are skipped; preprocessor lines end a header.
 */
export function sketchFunctions(src: string): FunctionDef[] {
  const code = blankNonCode(src);
  const defs: FunctionDef[] = [];
  let depth = 0;
  let headerStart = 0;
  let i = 0;
  const lineAt = (offset: number) => code.slice(0, offset).split('\n').length;
  while (i < code.length) {
    const c = code[i];
    if (depth === 0 && c === '#' && /(^|\n)[ \t]*$/.test(code.slice(Math.max(0, i - 200), i))) {
      // A preprocessor line (with continuations): not part of any header.
      let j = i;
      while (j < code.length && !(code[j] === '\n' && code[j - 1] !== '\\')) j += 1;
      i = j;
      headerStart = i;
      continue;
    }
    if (c === '{') {
      if (depth === 0) {
        const text = code.slice(headerStart, i);
        const header = text.replace(/\s+/g, ' ').trim();
        const m = /^((?:template\s*<[^>]*>\s*)?[A-Za-z_][\w\s*&:<>,]*?[\s*&])([A-Za-z_]\w*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(const)?$/.exec(header);
        if (m && !NOT_FUNCTIONS.has(m[2]) && !/^(class|struct|union|enum|namespace|typedef)\b/.test(m[1].trim())) {
          const lead = text.length - text.trimStart().length;
          defs.push({ name: m[2], header, start: headerStart + lead, line: lineAt(headerStart + lead) });
        }
      }
      depth += 1;
    } else if (c === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) headerStart = i + 1;
    } else if (c === ';' && depth === 0) {
      headerStart = i + 1;
    }
    i += 1;
  }
  return defs;
}

/**
 * The C++ the Arduino IDE compiles for a sketch: `#include <Arduino.h>`, the
 * sketch up to its first function, a prototype for each function it defines,
 * then the rest, with #line so diagnostics name the sketch's own lines.
 * Prototypes are written even when the sketch declares the function itself,
 * as the IDE does: a repeated declaration is legal C++, and a declaration
 * that differs from the definition (Waveshare's IR demo has one) is just
 * another overload. `path` is how the compiler should name the file.
 */
export function sketchToCpp(src: string, path: string): string {
  const defs = sketchFunctions(src);
  const quoted = JSON.stringify(path);
  if (defs.length === 0) return `#include <Arduino.h>\n#line 1 ${quoted}\n${src}`;
  const prototypes = [...new Set(defs.map((d) => `${d.header.replace(/\s*=\s*[^,)]+/g, '')};`))];
  const lineStart = src.lastIndexOf('\n', defs[0].start - 1) + 1;
  const firstLine = src.slice(0, lineStart).split('\n').length;
  return `#include <Arduino.h>\n#line 1 ${quoted}\n${src.slice(0, lineStart)}${prototypes.join('\n')}\n#line ${firstLine} ${quoted}\n${src.slice(lineStart)}`;
}

/** A compiled board program. */
export interface Built {
  wasm: Uint8Array;
  style: 'register-level main()' | 'Arduino setup()/loop()';
}

/** Compiles board programs; one per compiler (the runtime's objects are kept between builds). */
export class FirmwareCompiler {
  private runtimeFor: string | null = null;
  private board: BoardBuild | null = null;
  private builds = 0;
  private readonly dirs = new Set<string>();

  /** `log()` returns everything the compiler has written so far (diagnostics). */
  constructor(private readonly api: ClangApi, private readonly log: () => string) {}

  /** The folder of the latest build (diagnostics name files inside it). */
  get folder(): string {
    return `p${this.builds}`;
  }

  /** Compile the board runtime ({ 'fw/<path>': text }, or a function that fetches it) unless it already is. */
  async loadRuntime(key: string, source: Record<string, string> | (() => Promise<Record<string, string>>)): Promise<void> {
    if (this.runtimeFor === key) return;
    const files = typeof source === 'function' ? await source() : source;
    for (const [path, text] of Object.entries(files)) this.put(path, text);
    const board = JSON.parse(files['fw/build.json'] ?? 'null') as BoardBuild | null;
    if (!board) throw new Error('the board runtime has no build.json');
    const before = this.log().length;
    for (const src of board.sources) {
      // -w: library warnings are not the participant's (the Arduino IDE hides them too).
      await this.cc(`fw/${src}`, this.runtimeObject(src), board, [...board.runtimeInclude, ...board.include].map((d) => `fw/${d}`), ['-w']);
    }
    const out = this.log().slice(before);
    if (/\berror:/.test(out)) throw new Error(`the board runtime did not compile:\n${out}`);
    this.board = board;
    this.runtimeFor = key;
  }

  /** Build a program ({ name: text }; folders allowed in names). */
  async build(files: Record<string, string>): Promise<Built> {
    const board = this.board;
    if (!board) throw new Error('the board runtime is not loaded');
    this.builds += 1;
    const folder = this.folder;
    const ownMain = hasOwnMain(files);
    const objects = board.sources.filter((s) => !(ownMain && s === board.main)).map((s) => this.runtimeObject(s));
    for (const [name, text] of Object.entries(files)) this.put(`${folder}/${name}`, name.endsWith('.ino') ? sketchToCpp(text, `${folder}/${name}`) : text);
    let failed = false;
    for (const name of Object.keys(files).filter(isSource)) {
      const before = this.log().length;
      const obj = `${folder}_${name.replace(/\//g, '_')}.o`;
      // The core and libraries as system headers: their warnings are not the participant's.
      const system = board.include.flatMap((d) => ['-isystem', `fw/${d}`]);
      await this.cc(`${folder}/${name}`, obj, board, [folder], ['-Dmain=firmware_main', ...system]);
      if (/\berror:/.test(this.log().slice(before))) failed = true;
      objects.push(obj);
    }
    if (failed) throw new Error('compile errors');
    const lld = await this.api.getModule(this.api.lldFilename);
    const out = `${folder}.wasm`;
    const before = this.log().length;
    try {
      await this.api.run(lld, 'wasm-ld', '--no-threads', '--allow-undefined', '--gc-sections', '-z', 'stack-size=262144',
        '-Llib/wasm32-wasi', 'lib/wasm32-wasi/crt1.o', ...objects, '-lc++', '-lc++abi', '-lc', '-o', out);
    } catch (err) {
      if (!/exited with code/.test(err instanceof Error ? err.message : String(err))) throw err;
    }
    if (/\berror:/.test(this.log().slice(before))) throw new Error('link errors');
    return { wasm: this.api.memfs.getFileContents(out).slice(), style: ownMain ? 'register-level main()' : 'Arduino setup()/loop()' };
  }

  private runtimeObject(src: string): string {
    return `rt_${src.replace(/[/.]/g, '_')}.o`;
  }

  private async cc(input: string, obj: string, board: BoardBuild, include: string[], extra: string[] = []): Promise<void> {
    const clang = await this.api.getModule(this.api.clangFilename);
    const common = this.api.clangCommonArgs.filter((a) => a !== '-fcolor-diagnostics');
    const cxx = /\.(cpp|ino)$/.test(input);
    try {
      await this.api.run(clang, 'clang', '-cc1', '-emit-obj', '-triple', 'wasm32-unknown-wasi', ...common,
        ...COMMON_FLAGS, ...(cxx ? CXX_FLAGS : C_FLAGS), ...board.defines.map((d) => `-D${d}`),
        ...include.flatMap((d) => ['-I', d]), ...extra, '-x', cxx ? 'c++' : 'c', '-o', obj, input);
    } catch (err) {
      // clang exits non-zero on errors; its diagnostics are in the log, which the caller checks.
      if (!/exited with code/.test(err instanceof Error ? err.message : String(err))) throw err;
    }
  }

  private put(path: string, text: string): void {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const d = parts.slice(0, i).join('/');
      if (!this.dirs.has(d)) {
        this.api.memfs.addDirectory(d);
        this.dirs.add(d);
      }
    }
    this.api.memfs.addFile(path, text);
  }
}
