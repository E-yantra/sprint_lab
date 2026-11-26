/**
 * Autosave of the editor's code, per exercise and file, in this browser's
 * localStorage. A per-viewer convenience: storage can be blocked (private
 * windows) or full, and then saving silently does nothing.
 */

export type StorageGetter = () => Storage | null;

export const browserStorage: StorageGetter = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const PREFIX = 'simlab.code.';
const key = (exercise: string, file: string) => `${PREFIX}${exercise}:${file}`;

export interface SavedCode { exercise: string; file: string; text: string }

export class CodeStore {
  private readonly listeners = new Set<(saved: SavedCode, ok: boolean) => void>();

  constructor(private readonly storage: StorageGetter = browserStorage) {}

  /** Called after every save (e.g. to copy the file to a linked folder); ok is false when the browser refused it (storage full or blocked). */
  onSave(cb: (saved: SavedCode, ok: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Every file saved in this browser, by exercise. */
  entries(): SavedCode[] {
    const out: SavedCode[] = [];
    try {
      const s = this.storage();
      if (!s) return out;
      for (let i = 0; i < s.length; i += 1) {
        const k = s.key(i);
        if (!k?.startsWith(PREFIX)) continue;
        const rest = k.slice(PREFIX.length);
        const colon = rest.lastIndexOf(':');
        if (colon <= 0) continue;
        out.push({ exercise: rest.slice(0, colon), file: rest.slice(colon + 1), text: s.getItem(k) ?? '' });
      }
    } catch {
      // Blocked storage: nothing saved.
    }
    return out.sort((a, b) => `${a.exercise}/${a.file}`.localeCompare(`${b.exercise}/${b.file}`));
  }

  load(exercise: string, file: string): string | null {
    try {
      return this.storage()?.getItem(key(exercise, file)) ?? null;
    } catch {
      return null;
    }
  }

  save(exercise: string, file: string, text: string): void {
    try {
      this.storage()?.setItem(key(exercise, file), text);
    } catch {
      // Blocked or full: autosave is a convenience, the editor keeps working.
      for (const cb of this.listeners) cb({ exercise, file, text }, false);
      return;
    }
    for (const cb of this.listeners) cb({ exercise, file, text }, true);
  }

  clear(exercise: string, file: string): void {
    try {
      this.storage()?.removeItem(key(exercise, file));
    } catch {
      // As above.
    }
  }
}
