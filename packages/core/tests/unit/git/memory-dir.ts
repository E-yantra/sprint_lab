/** An in-memory File System Access directory (the parts FolderFs uses), for tests. */
import type { DirLike, FileLike } from '../../../src/git/folder-fs';

const err = (name: string) => Object.assign(new Error(name), { name });

export class MemFile implements FileLike {
  readonly kind = 'file' as const;
  data = new Uint8Array();
  mtime = Date.now();
  constructor(readonly name: string) {}
  async getFile(): Promise<File> {
    return new File([this.data.slice()], this.name, { lastModified: this.mtime });
  }
  async createWritable() {
    const chunks: Uint8Array[] = [];
    return {
      write: async (d: BufferSource | Blob | string) => {
        if (typeof d === 'string') chunks.push(new TextEncoder().encode(d));
        else if (d instanceof Blob) chunks.push(new Uint8Array(await d.arrayBuffer()));
        else chunks.push(new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d));
      },
      close: async () => {
        const size = chunks.reduce((n, c) => n + c.length, 0);
        const all = new Uint8Array(size);
        let o = 0;
        for (const c of chunks) { all.set(c, o); o += c.length; }
        this.data = all;
        this.mtime = Date.now();
      },
    };
  }
}

export class MemDir implements DirLike {
  readonly kind = 'directory' as const;
  readonly children = new Map<string, MemDir | MemFile>();
  constructor(readonly name: string) {}
  async getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<MemDir> {
    const c = this.children.get(name);
    if (c instanceof MemDir) return c;
    if (c) throw err('TypeMismatchError');
    if (!o?.create) throw err('NotFoundError');
    const d = new MemDir(name);
    this.children.set(name, d);
    return d;
  }
  async getFileHandle(name: string, o?: { create?: boolean }): Promise<MemFile> {
    const c = this.children.get(name);
    if (c instanceof MemFile) return c;
    if (c) throw err('TypeMismatchError');
    if (!o?.create) throw err('NotFoundError');
    const f = new MemFile(name);
    this.children.set(name, f);
    return f;
  }
  async removeEntry(name: string, o?: { recursive?: boolean }): Promise<void> {
    const c = this.children.get(name);
    if (!c) throw err('NotFoundError');
    if (c instanceof MemDir && c.children.size && !o?.recursive) throw err('InvalidModificationError');
    this.children.delete(name);
  }
  async *entries(): AsyncIterable<[string, MemDir | MemFile]> {
    for (const e of [...this.children.entries()]) yield e;
  }
}
