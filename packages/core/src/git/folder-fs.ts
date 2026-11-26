/**
 * The linked folder (a File System Access directory handle) as the small Node-style
 * `fs.promises` that isomorphic-git needs: readFile, writeFile, unlink, readdir, mkdir,
 * rmdir, stat, lstat (readlink/symlink: not supported; chmod: ignored). Paths are
 * '/'-separated and relative to the folder ('/' is the folder itself). Errors carry the
 * Node codes isomorphic-git looks for (ENOENT, ENOTDIR, EEXIST, ENOTEMPTY).
 */

/** The parts of FileSystemDirectoryHandle / FileSystemFileHandle used here. */
export interface DirLike {
  readonly kind?: 'directory';
  name: string;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirLike>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileLike>;
  removeEntry(name: string, o?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterable<[string, DirLike | FileLike]>;
}
export interface FileLike {
  readonly kind?: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: BufferSource | Blob | string): Promise<void>; close(): Promise<void> }>;
}

export class FsError extends Error {
  constructor(readonly code: string, path: string) {
    super(`${code}: ${path}`);
  }
}

export interface Stat {
  type: 'file' | 'dir';
  mode: number;
  size: number;
  ino: number;
  mtimeMs: number;
  ctimeMs: number;
  uid: number;
  gid: number;
  dev: number;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

const parts = (path: string) => path.split('/').filter((p) => p && p !== '.');
const isDir = (h: DirLike | FileLike): h is DirLike => 'getDirectoryHandle' in h;

function mapError(err: unknown, path: string): never {
  const name = (err as { name?: string })?.name;
  if (err instanceof FsError) throw err;
  if (name === 'NotFoundError') throw new FsError('ENOENT', path);
  if (name === 'TypeMismatchError') throw new FsError('ENOTDIR', path);
  if (name === 'InvalidModificationError') throw new FsError('ENOTEMPTY', path);
  throw err;
}

export class FolderFs {
  /** Directory handles by path: git walks the same few folders (.git/objects/xx) again and again. */
  private readonly dirs = new Map<string, DirLike>();

  constructor(readonly root: DirLike) {
    this.dirs.set('', root);
  }

  /** The `fs` object isomorphic-git takes. */
  get client(): { promises: FolderFs } {
    return { promises: this };
  }

  private async dir(names: string[], path: string): Promise<DirLike> {
    const key = names.join('/');
    const known = this.dirs.get(key);
    if (known) return known;
    const parent = await this.dir(names.slice(0, -1), path);
    try {
      const d = await parent.getDirectoryHandle(names[names.length - 1]);
      this.dirs.set(key, d);
      return d;
    } catch (err) {
      return mapError(err, path);
    }
  }

  private async entry(path: string): Promise<DirLike | FileLike> {
    const names = parts(path);
    if (names.length === 0) return this.root;
    const parent = await this.dir(names.slice(0, -1), path);
    const name = names[names.length - 1];
    try {
      return await parent.getFileHandle(name);
    } catch (err) {
      const n = (err as { name?: string })?.name;
      if (n !== 'TypeMismatchError' && n !== 'NotFoundError') return mapError(err, path);
    }
    return this.dir(names, path);
  }

  async readFile(path: string, opts?: { encoding?: string } | string): Promise<Uint8Array | string> {
    const h = await this.entry(path);
    if (isDir(h)) throw new FsError('EISDIR', path);
    const bytes = new Uint8Array(await (await h.getFile()).arrayBuffer());
    const encoding = typeof opts === 'string' ? opts : opts?.encoding;
    if (encoding === 'utf8' || encoding === 'utf-8') return new TextDecoder().decode(bytes);
    const B = (globalThis as { Buffer?: { from(b: Uint8Array): Uint8Array } }).Buffer;
    return B ? B.from(bytes) : bytes;
  }

  async writeFile(path: string, data: Uint8Array | string, _opts?: unknown): Promise<void> {
    const names = parts(path);
    const parent = await this.dir(names.slice(0, -1), path);
    try {
      const fh = await parent.getFileHandle(names[names.length - 1], { create: true });
      const w = await fh.createWritable();
      await w.write(typeof data === 'string' ? data : new Uint8Array(data));
      await w.close();
    } catch (err) {
      mapError(err, path);
    }
  }

  async unlink(path: string): Promise<void> {
    const names = parts(path);
    const parent = await this.dir(names.slice(0, -1), path);
    const h = await this.entry(path);
    if (isDir(h)) throw new FsError('EISDIR', path);
    try {
      await parent.removeEntry(names[names.length - 1]);
    } catch (err) {
      mapError(err, path);
    }
  }

  async readdir(path: string): Promise<string[]> {
    const h = await this.entry(path);
    if (!isDir(h)) throw new FsError('ENOTDIR', path);
    const names: string[] = [];
    for await (const [name] of h.entries()) names.push(name);
    return names.sort();
  }

  async mkdir(path: string, _opts?: unknown): Promise<void> {
    const names = parts(path);
    if (names.length === 0) throw new FsError('EEXIST', path);
    const parent = await this.dir(names.slice(0, -1), path);
    const name = names[names.length - 1];
    let exists = true;
    try {
      await parent.getDirectoryHandle(name);
    } catch (err) {
      const n = (err as { name?: string })?.name;
      if (n === 'TypeMismatchError') throw new FsError('EEXIST', path);
      if (n !== 'NotFoundError') mapError(err, path);
      exists = false;
    }
    if (exists) throw new FsError('EEXIST', path);
    try {
      this.dirs.set(names.join('/'), await parent.getDirectoryHandle(name, { create: true }));
    } catch (err) {
      mapError(err, path);
    }
  }

  async rmdir(path: string, _opts?: unknown): Promise<void> {
    const names = parts(path);
    if (names.length === 0) throw new FsError('EPERM', path);
    if ((await this.readdir(path)).length > 0) throw new FsError('ENOTEMPTY', path);
    const parent = await this.dir(names.slice(0, -1), path);
    try {
      await parent.removeEntry(names[names.length - 1]);
    } catch (err) {
      mapError(err, path);
    }
    const key = names.join('/');
    for (const k of [...this.dirs.keys()]) if (k === key || k.startsWith(`${key}/`)) this.dirs.delete(k);
  }

  async stat(path: string): Promise<Stat> {
    const h = await this.entry(path);
    if (isDir(h)) return stat('dir', 0, 0);
    const f = await h.getFile();
    return stat('file', f.size, f.lastModified);
  }

  lstat(path: string): Promise<Stat> {
    return this.stat(path);
  }

  async readlink(path: string): Promise<string> {
    throw new FsError('ENOENT', path);
  }

  async symlink(_target: string, path: string): Promise<void> {
    throw new FsError('EPERM', path);
  }

  async chmod(): Promise<void> {
    // Folders opened from a web page have no file modes.
  }
}

function stat(type: 'file' | 'dir', size: number, mtimeMs: number): Stat {
  return {
    type, size, mtimeMs, ctimeMs: mtimeMs, mode: type === 'dir' ? 0o40000 : 0o100644, ino: 0, uid: 0, gid: 0, dev: 0,
    isFile: () => type === 'file', isDirectory: () => type === 'dir', isSymbolicLink: () => false,
  };
}
