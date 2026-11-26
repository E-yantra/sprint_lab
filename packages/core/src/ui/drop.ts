/** Read a dropped folder / zip, or a file-input selection, into path -> bytes entries. */
import { unzipEntries } from '../exercise/loader';

export interface Dropped {
  name: string;
  entries: Map<string, Uint8Array>;
}

/** From <input type=file> (a .zip, or a folder via webkitdirectory) or loose dropped files. */
export async function readFileList(files: ArrayLike<File>): Promise<Dropped> {
  const list = Array.from(files); // capture synchronously: browsers empty the list later
  if (list.length === 1 && list[0].name.toLowerCase().endsWith('.zip')) {
    const bytes = new Uint8Array(await list[0].arrayBuffer());
    return { name: list[0].name.replace(/\.zip$/i, ''), entries: unzipEntries(bytes) };
  }
  const entries = new Map<string, Uint8Array>();
  for (const f of list) entries.set(f.webkitRelativePath || f.name, new Uint8Array(await f.arrayBuffer()));
  const folder = list[0]?.webkitRelativePath?.split('/')[0];
  return { name: folder || list[0]?.name || 'dropped scene', entries };
}

/** Drag-and-drop: a folder (walked recursively), a .zip, or loose files. */
export function readDataTransfer(dt: DataTransfer): Promise<Dropped> {
  // Must run synchronously inside the drop event, before any await.
  const items = Array.from(dt.items)
    .map((item) => item.webkitGetAsEntry())
    .filter((e): e is FileSystemEntry => e !== null);
  if (items.length === 1 && items[0].isDirectory) {
    const dir = items[0] as FileSystemDirectoryEntry;
    return (async () => {
      const entries = new Map<string, Uint8Array>();
      await walk(dir, '', entries);
      return { name: dir.name, entries };
    })();
  }
  return readFileList(dt.files);
}

async function walk(dir: FileSystemDirectoryEntry, prefix: string, out: Map<string, Uint8Array>): Promise<void> {
  const reader = dir.createReader();
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return;
    for (const entry of batch) {
      if (entry.isDirectory) {
        await walk(entry as FileSystemDirectoryEntry, `${prefix}${entry.name}/`, out);
      } else {
        const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
        out.set(prefix + entry.name, new Uint8Array(await file.arrayBuffer()));
      }
    }
  }
}
