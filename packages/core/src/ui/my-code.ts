/**
 * MY CODE (in the Explorer): where the participant's code is kept, the same
 * three ways as eY-Web-Lab's file saving (its docs/saving-files.md):
 *
 *   A. Saved in this browser: automatic (the editor's autosave, CodeStore),
 *      with the time of the last save. Brought back when the exercise opens.
 *   B. Download / Upload: every exercise's code as one .zip
 *      (<theme>/<exercise>/<file>), and the same .zip restored.
 *   C. Linked folder (Chrome and Edge): each save is also written to
 *      <folder>/e-yugma/<theme>/<exercise>/<file>, readable on the computer.
 *      Load changes brings files edited there back into the editor.
 *
 * Nothing leaves the computer. Paths from a .zip or the folder are checked
 * (no absolute paths or ..) and only code files (.py, .ino, .cpp, .c, .h, .hpp) are taken.
 */
import { unzipSync, zipSync } from 'fflate';
import type { CodeStore, SavedCode } from './code-store';
import { setLabel } from './icons';
import { RepoLink } from './repo-link';

const CODE = /\.(py|ino|cpp|c|h|hpp)$/;
const ROOT = 'e-yugma';
const DB = 'simlab-files';

export interface MyCodeHandlers {
  /** The exercise shown now (its id, e.g. spark/01-motors), or null for a dropped scene. */
  current(): string | null;
  /** Its editable files (path -> text as the editor has it now). */
  currentFiles(): Record<string, string>;
  /** A file of the current exercise was restored (Upload / Load changes): show it in the editor. */
  onRestored(file: string, text: string): void;
  /** Save what the editor has now, before a download. */
  flush(): void;
  /** Graded task open: Load changes takes only versions committed in the folder's Git repository. */
  locked?(): boolean;
  download(filename: string, blob: Blob): void;
}

/** Folder access (the File System Access API), as far as this code uses it. */
interface DirHandle {
  name: string;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{
    getFile(): Promise<File>;
    createWritable(): Promise<{ write(d: string): Promise<void>; close(): Promise<void> }>;
  }>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
}
type FolderState = 'none' | 'linked' | 'needs-permission';

/** A zip or folder path as <exercise id>/<file>, or null when it is not a code file of a valid exercise. */
export function splitCodePath(path: string): { exercise: string; file: string } | null {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts[0] === ROOT) parts.shift();
  if (parts.length < 2 || parts.some((p) => p === '..' || p === '.') || path.startsWith('/')) return null;
  const file = parts[parts.length - 1];
  if (!CODE.test(file)) return null;
  const segments = parts.slice(0, -1);
  if (!segments.every((s) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(s))) return null;
  return { exercise: segments.join('/'), file };
}

/** The .zip of every saved file: <exercise>/<file> (exercise ids are theme/folder). */
export function zipCode(entries: SavedCode[]): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const enc = new TextEncoder();
  for (const e of entries) if (!e.exercise.includes(':')) files[`${ROOT}/${e.exercise}/${e.file}`] = enc.encode(e.text);
  return zipSync(files, { mtime: new Date() });
}

export function unzipCode(bytes: Uint8Array): SavedCode[] {
  const dec = new TextDecoder();
  const out: SavedCode[] = [];
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    const where = splitCodePath(path);
    if (where && data.length <= 512 * 1024) out.push({ ...where, text: dec.decode(data) });
  }
  return out;
}

export class MyCode {
  private readonly state: HTMLElement;
  private readonly folderLine: HTMLElement;
  private readonly note: HTMLElement;
  private readonly linkButton: HTMLButtonElement;
  private readonly loadButton: HTMLButtonElement;
  private readonly unlinkButton: HTMLButtonElement;
  private readonly forget: HTMLButtonElement;
  private folder: DirHandle | null = null;
  private folderState: FolderState = 'none';
  private writing: Promise<void> = Promise.resolve();
  private forgetArmed = false;

  constructor(private readonly root: HTMLElement, private readonly store: CodeStore, private readonly h: MyCodeHandlers) {
    const doc = root.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string) => {
      const n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    };
    root.classList.add('my-code');
    this.state = el('p', 'my-code-state');
    this.state.setAttribute('role', 'status');
    const actions = el('div', 'my-code-actions');
    const download = el('button');
    download.type = 'button';
    download.dataset.action = 'download-code';
    setLabel(download, 'save', 'Download', 'Download the code of every exercise as one .zip file');
    download.addEventListener('click', () => this.download());
    const upload = el('label', 'file-btn');
    upload.dataset.action = 'upload-code';
    upload.title = 'Bring back code from a .zip made with Download (it replaces the saved files of the same name)';
    const input = el('input');
    input.type = 'file';
    input.accept = '.zip';
    input.hidden = true;
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      input.value = '';
      if (f) void this.upload(f);
    });
    upload.append('Upload', input);
    this.linkButton = el('button');
    this.linkButton.type = 'button';
    this.linkButton.dataset.action = 'link-folder';
    this.linkButton.addEventListener('click', () => void this.link());
    this.loadButton = el('button', '', 'Load changes');
    this.loadButton.type = 'button';
    this.loadButton.dataset.action = 'load-folder';
    this.loadButton.title = 'Bring this exercise\'s files from the linked folder into the editor (after editing them on the computer)';
    this.loadButton.addEventListener('click', () => void this.loadChanges());
    this.unlinkButton = el('button', '', 'Unlink');
    this.unlinkButton.type = 'button';
    this.unlinkButton.dataset.action = 'unlink-folder';
    this.unlinkButton.title = 'Stop copying to the folder (the files already there stay)';
    this.unlinkButton.addEventListener('click', () => void this.unlink());
    // eLSI-Sprint: no Download / Upload (code stays in the browser and the linked folder; submissions go to the grading server).
    void download;
    void upload;
    actions.append(this.linkButton, this.loadButton, this.unlinkButton);
    this.folderLine = el('p', 'my-code-folder');
    this.note = el('p', 'my-code-note');
    this.note.hidden = true;
    this.forget = el('button', '', 'Remove my saved code from this browser');
    this.forget.type = 'button';
    this.forget.dataset.action = 'forget-code';
    this.forget.className = 'my-code-forget';
    this.forget.addEventListener('click', () => this.forgetAll());
    let storage: Storage | null = null;
    try {
      storage = doc.defaultView?.localStorage ?? null;
    } catch {
      storage = null;
    }
    const repo = new RepoLink(doc, storage);
    root.replaceChildren(this.state, actions, this.folderLine, this.note, repo.element, this.forget);
    store.onSave((saved, ok) => this.onSaved(saved, ok));
    this.showState('idle');
    this.renderFolder();
    void this.restoreFolder();
  }

  /** Something to tell the participant (e.g. why a folder cannot be linked). */
  say(text: string): void {
    this.note.textContent = text;
    this.note.hidden = text === '';
  }

  private showState(kind: 'idle' | 'saved' | 'saving' | 'warn', text?: string): void {
    const count = this.store.entries().length;
    this.state.className = `my-code-state${kind === 'saving' ? ' saving' : kind === 'warn' ? ' warn' : ''}`;
    const dot = this.state.ownerDocument.createElement('span');
    dot.className = 'dot';
    const words = text ?? (kind === 'saved'
      ? `Saved in this browser at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : count ? `${count} file${count === 1 ? '' : 's'} saved in this browser` : 'Your code is saved in this browser as you type');
    this.state.replaceChildren(dot, words);
  }

  private onSaved(saved: SavedCode, ok: boolean): void {
    if (!ok) {
      this.showState('warn', 'Not saved: this browser refused (storage full or blocked). Use Download to keep your code.');
      return;
    }
    this.showState('saved');
    if (this.folderState === 'linked') this.queueWrite([saved]);
  }

  private download(): void {
    this.h.flush();
    const entries = this.store.entries();
    if (entries.length === 0) {
      this.say('Nothing to download yet: edit a program first.');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    this.h.download(`e-yugma-code-${stamp}.zip`, new Blob([zipCode(entries).slice()], { type: 'application/zip' }));
    this.say('');
  }

  private async upload(file: File): Promise<void> {
    let entries: SavedCode[];
    try {
      entries = unzipCode(new Uint8Array(await file.arrayBuffer()));
    } catch {
      this.say(`${file.name} is not a .zip made with Download.`);
      return;
    }
    if (entries.length === 0) {
      this.say(`${file.name} has no code files (.py, .ino, .cpp, .c, .h) in exercise folders.`);
      return;
    }
    this.restore(entries);
    this.say(`Restored ${entries.length} file${entries.length === 1 ? '' : 's'} from ${file.name}.`);
  }

  private restore(entries: SavedCode[]): void {
    const current = this.h.current();
    const editable = this.h.currentFiles();
    for (const e of entries) {
      this.store.save(e.exercise, e.file, e.text);
      if (e.exercise === current && e.file in editable) this.h.onRestored(e.file, e.text);
    }
  }

  // ---------------------------------------------------------------- linked folder

  /** Why a folder cannot be linked on this page, or '' when it can (same checks as eY-Web-Lab). */
  private folderProblem(): string {
    const w = window as Window & { showDirectoryPicker?: unknown };
    if (!window.isSecureContext) return 'Your browser allows a folder on your computer only on a secure (https) page. Your code is still saved in this browser, and Download still works.';
    if (typeof w.showDirectoryPicker !== 'function') {
      return 'This browser cannot use a folder on your computer: use Google Chrome or Microsoft Edge for this. Your code is still saved in this browser, and Download still works.';
    }
    return '';
  }

  private async link(): Promise<void> {
    const problem = this.folderProblem();
    if (problem) {
      this.say(problem);
      return;
    }
    try {
      let handle: DirHandle | null = null;
      if (this.folderState === 'needs-permission' && this.folder?.requestPermission) {
        if ((await this.folder.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
        handle = this.folder;
      }
      const pick = (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker;
      handle ??= await pick.call(window, { id: 'e-yugma', mode: 'readwrite', startIn: 'documents' });
      this.folder = handle;
      this.folderState = 'linked';
      await saveHandle(handle);
      this.h.flush();
      // Linking must not overwrite what is already in the folder (e.g. a teammate's newer code in a fresh
      // clone of the team's repository): those files are kept, and Load changes brings them in.
      const kept: string[] = [];
      this.queueWrite(this.store.entries(), kept);
      await this.writing;
      this.say(kept.length
        ? `Linked. ${kept.length} file${kept.length === 1 ? ' was' : 's were'} already in the folder and kept as they are (${kept.slice(0, 3).join(', ')}${kept.length > 3 ? ', …' : ''}): open that task and press Load changes to use the folder's version.`
        : '');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') this.say(`Could not use the folder: ${(err as Error).message}`);
    }
    this.renderFolder();
  }

  private async unlink(): Promise<void> {
    this.folder = null;
    this.folderState = 'none';
    await saveHandle(null);
    this.renderFolder();
  }

  private async restoreFolder(): Promise<void> {
    const handle = await loadHandle();
    if (!handle) return;
    this.folder = handle;
    const p = await handle.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt' as PermissionState);
    this.folderState = p === 'granted' ? 'linked' : 'needs-permission';
    this.renderFolder();
  }

  /** Write saved files to the linked folder. With `keepExisting`, files already there with other text are left alone (and listed in it). */
  private queueWrite(entries: SavedCode[], keepExisting?: string[]): void {
    const folder = this.folder;
    if (!folder) return;
    this.writing = this.writing.then(async () => {
      try {
        for (const e of entries) {
          if (e.exercise.includes(':')) continue; // a dropped scene has no stable folder
          const dir = await dirFor(folder, e.exercise, true);
          if (keepExisting) {
            let there: string | null = null;
            try {
              there = await (await (await dir.getFileHandle(e.file)).getFile()).text();
            } catch {
              there = null; // not in the folder yet: write it
            }
            if (there !== null && there !== e.text) {
              keepExisting.push(`${e.exercise}/${e.file}`);
              continue;
            }
          }
          const fh = await dir.getFileHandle(e.file, { create: true });
          const w = await fh.createWritable();
          await w.write(e.text);
          await w.close();
        }
      } catch (err) {
        this.folderState = 'needs-permission';
        this.renderFolder();
        this.showState('warn', `Saved in this browser, but not in the folder (${(err as Error).message}). Press Reconnect folder.`);
      }
    });
  }

  /** The linked folder (null unless linked with permission): the GIT tab works on it. */
  get linkedFolder(): DirHandle | null {
    return this.folderState === 'linked' ? this.folder : null;
  }

  /** The open exercise's files as the folder has them (only those that differ from the editor). */
  private async folderChanges(exercise: string): Promise<Array<{ file: string; text: string }> | null> {
    if (!this.folder) return null;
    const editable = this.h.currentFiles();
    const out: Array<{ file: string; text: string }> = [];
    let dir: DirHandle;
    try {
      dir = await dirFor(this.folder, exercise, false);
    } catch {
      return null;
    }
    for (const [file, now] of Object.entries(editable)) {
      let text: string;
      try {
        text = await (await (await dir.getFileHandle(file)).getFile()).text();
      } catch {
        continue; // not in the folder
      }
      if (text !== now) out.push({ file, text });
    }
    return out;
  }

  private take(exercise: string, file: string, text: string): void {
    this.store.save(exercise, file, text);
    this.h.onRestored(file, text);
  }

  private async loadChanges(): Promise<void> {
    const exercise = this.h.current();
    if (!this.folder || !exercise) return;
    await this.writing;
    const changes = await this.folderChanges(exercise);
    if (changes === null) {
      this.say(`The folder has no copy of this exercise yet (${ROOT}/${exercise}/).`);
      return;
    }
    let loaded = 0;
    const refused: string[] = [];
    for (const { file, text } of changes) {
      if (this.h.locked?.()) {
        const { isCommitted } = await import('../git/git-shell');
        const verdict = await isCommitted(this.folder as unknown as import('../git/folder-fs').DirLike, `${ROOT}/${exercise}/${file}`, text).catch(() => 'no' as const);
        if (verdict === 'not-a-repo') {
          this.say('On graded tasks, Load changes takes only versions committed with Git, and the linked folder is not a Git repository. Clone your team repository in the GIT tab first (Start here, section 5).');
          return;
        }
        if (verdict === 'no') {
          refused.push(file);
          continue;
        }
      }
      this.take(exercise, file, text);
      loaded += 1;
    }
    if (refused.length) {
      this.say(`Not loaded: ${refused.join(', ')} in the folder is not a committed version. On graded tasks only versions committed with Git can be loaded (git restore or git pull in the GIT tab bring them in by themselves).`);
    } else {
      this.say(loaded ? `Loaded ${loaded} changed file${loaded === 1 ? '' : 's'} from the folder.` : 'The folder has no changes for this exercise.');
    }
  }

  /**
   * Git (the GIT tab) changed files in the folder: show the open exercise's ones in the editor.
   * These came from commits (restore, pull, switch), so no commit check is needed.
   */
  async reloadFromGit(paths: string[] | 'all'): Promise<void> {
    const exercise = this.h.current();
    if (!this.folder || !exercise) return;
    const changes = await this.folderChanges(exercise);
    for (const { file, text } of changes ?? []) {
      if (paths === 'all' || paths.includes(`${ROOT}/${exercise}/${file}`)) this.take(exercise, file, text);
    }
  }

  /** After a clone into the folder: write the code saved in this browser back over it. Returns how many files differ from the clone. */
  async afterClone(): Promise<number> {
    const folder = this.folder;
    if (!folder) return 0;
    this.h.flush();
    const entries = this.store.entries().filter((e) => !e.exercise.includes(':'));
    let differ = 0;
    for (const e of entries) {
      try {
        const there = await (await (await (await dirFor(folder, e.exercise, false)).getFileHandle(e.file)).getFile()).text();
        if (there !== e.text) differ += 1;
      } catch {
        differ += 1;
      }
    }
    this.queueWrite(entries);
    await this.writing;
    return differ;
  }

  private forgetAll(): void {
    if (!this.forgetArmed) {
      this.forgetArmed = true;
      this.forget.textContent = 'Click again to remove all saved code from this browser';
      setTimeout(() => {
        this.forgetArmed = false;
        this.forget.textContent = 'Remove my saved code from this browser';
      }, 4000);
      return;
    }
    for (const e of this.store.entries()) this.store.clear(e.exercise, e.file);
    this.forgetArmed = false;
    this.forget.textContent = 'Remove my saved code from this browser';
    this.showState('idle', 'Removed from this browser. Reset in the editor brings back the starter.');
  }

  private renderFolder(): void {
    const linked = this.folderState === 'linked';
    setLabel(this.linkButton, 'open', linked ? 'Folder linked' : this.folderState === 'needs-permission' ? 'Reconnect folder' : 'Link a folder',
      linked ? 'Your code is also copied to this folder each time it is saved. Click to choose another folder.'
        : 'Keep a copy of your code in a folder on this computer (Chrome and Edge)');
    this.loadButton.hidden = !linked;
    this.unlinkButton.hidden = this.folderState === 'none';
    this.folderLine.textContent = this.folder && this.folderState !== 'none'
      ? `${linked ? 'Copied to' : 'Linked (needs permission again):'} ${this.folder.name}/${ROOT}/`
      : '';
  }
}

async function dirFor(root: DirHandle, exercise: string, create: boolean): Promise<DirHandle> {
  let dir = await root.getDirectoryHandle(ROOT, { create });
  for (const part of exercise.split('/')) dir = await dir.getDirectoryHandle(part, { create });
  return dir;
}

// The linked folder's handle lives in IndexedDB (handles cannot go in localStorage).
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('folders');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function saveHandle(handle: DirHandle | null): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction('folders', 'readwrite');
      if (handle) t.objectStore('folders').put(handle, 'code');
      else t.objectStore('folders').delete('code');
      t.oncomplete = () => resolve();
      t.onerror = t.onabort = () => reject(t.error);
    });
  } catch {
    // Without IndexedDB the folder is linked for this visit only.
  }
}

async function loadHandle(): Promise<DirHandle | null> {
  try {
    const db = await openDb();
    return await new Promise<DirHandle | null>((resolve, reject) => {
      const r = db.transaction('folders', 'readonly').objectStore('folders').get('code');
      r.onsuccess = () => resolve((r.result as DirHandle | undefined) ?? null);
      r.onerror = () => reject(r.error);
    });
  } catch {
    return null;
  }
}
