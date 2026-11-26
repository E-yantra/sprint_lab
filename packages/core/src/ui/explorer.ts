/**
 * The Explorer sidebar: EXERCISES (published ones grouped by theme folder, plus a dropped "Custom"
 * scene; the Open menu, for a .zip file or a folder, sits under it in
 * index.html) and the current exercise's FILES. It fills the static markup in
 * index.html.
 */
import type { ExerciseFile } from '../exercise/files';
import { browserStorage, type StorageGetter } from './code-store';
import { setLabel } from './icons';
import type { ExerciseIndexEntry } from './picker';

const GROUPS_KEY = 'simlab.explorer.groups';

/** An exercise's group: its theme folder (pacbot/2a-… is in pacbot, titled from theme.yaml), or Exercises. */
export function themeOf(entry: ExerciseIndexEntry): { key: string; label: string } {
  const slash = entry.id.indexOf('/');
  return slash < 0 ? { key: '', label: 'Exercises' } : { key: entry.id.slice(0, slash), label: entry.theme ?? entry.id.slice(0, slash) };
}

export interface ExplorerHandlers {
  onExercise(id: string): void;
  onFile(file: ExerciseFile): void;
  onHide(): void;
  onShow(): void;
}

function onActivate(li: HTMLElement, run: () => void): void {
  li.addEventListener('click', run);
  li.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    run();
  });
}

export class Explorer {
  private readonly exercises: HTMLElement;
  private readonly files: HTMLElement;
  /** Exercise shown last time, so only a change of exercise forces its group open. */
  private shownId: string | null = null;
  /** Open (true) or closed groups by theme key, remembered across visits. */
  private openGroups: Record<string, boolean>;

  constructor(root: HTMLElement, private readonly handlers: ExplorerHandlers, private readonly storage: StorageGetter = browserStorage) {
    const find = (selector: string) => {
      const node = root.querySelector<HTMLElement>(selector);
      if (!node) throw new Error(`${selector} is missing from the Explorer markup`);
      return node;
    };
    this.exercises = find('#exercise-list');
    this.files = find('#file-list');
    const toggle = find('#explorer-toggle');
    const reopen = find('#explorer-reopen');
    setLabel(toggle, 'hide', '', 'Hide the Explorer');
    setLabel(reopen, 'show', '', 'Show the Explorer');
    toggle.addEventListener('click', () => handlers.onHide());
    reopen.addEventListener('click', () => handlers.onShow());
    this.setupOpenMenu(find('#open-menu') as HTMLDetailsElement, find('#open-button'));
    this.openGroups = this.loadGroups();
  }

  private loadGroups(): Record<string, boolean> {
    try {
      const saved: unknown = JSON.parse(this.storage()?.getItem(GROUPS_KEY) ?? '{}');
      return typeof saved === 'object' && saved !== null ? saved as Record<string, boolean> : {};
    } catch {
      return {};
    }
  }

  private saveGroups(): void {
    try {
      this.storage()?.setItem(GROUPS_KEY, JSON.stringify(this.openGroups));
    } catch {
      // Blocked storage: the groups just start closed again next visit.
    }
  }

  /** One Open button: its menu picks a .zip file or a folder (a file picker cannot offer both). */
  private setupOpenMenu(menu: HTMLDetailsElement, button: HTMLElement): void {
    setLabel(button, 'open', 'Open', 'Open an exercise from a .zip file or a folder');
    for (const input of menu.querySelectorAll('input')) input.addEventListener('change', () => { menu.open = false; });
    menu.ownerDocument.addEventListener('click', (e) => {
      if (menu.open && !menu.contains(e.target as Node)) menu.open = false;
    });
  }

  /** Exercises in one collapsible group per theme, in index order; a dropped scene sits above them as Custom. */
  setExercises(entries: ExerciseIndexEntry[], currentId: string | null, customName: string | null): void {
    const doc = this.exercises.ownerDocument;
    const blocks: HTMLElement[] = [];
    if (customName !== null) {
      const list = doc.createElement('ul');
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', 'Opened scene');
      const li = doc.createElement('li');
      li.className = 'custom';
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'true');
      li.textContent = `Custom: ${customName}`;
      list.append(li);
      blocks.push(list);
    }
    const groups = new Map<string, { label: string; entries: ExerciseIndexEntry[] }>();
    for (const e of entries) {
      const theme = themeOf(e);
      const group = groups.get(theme.key) ?? { label: theme.label, entries: [] };
      group.entries.push(e);
      groups.set(theme.key, group);
    }
    const changed = customName === null && currentId !== this.shownId;
    for (const [key, group] of groups) {
      const hasCurrent = customName === null && group.entries.some((e) => e.id === currentId);
      if (hasCurrent && changed) this.openGroups[key] = true;
      const details = doc.createElement('details');
      details.className = 'theme';
      details.dataset.theme = key || 'exercises';
      details.open = this.openGroups[key] ?? hasCurrent;
      const summary = doc.createElement('summary');
      const count = doc.createElement('span');
      count.className = 'count';
      count.textContent = String(group.entries.length);
      summary.append(doc.createTextNode(group.label), count);
      const list = doc.createElement('ul');
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', `${group.label} exercises`);
      list.append(...this.exerciseItems(group.entries, currentId, customName));
      details.append(summary, list);
      details.addEventListener('toggle', () => {
        this.openGroups[key] = details.open;
        this.saveGroups();
      });
      blocks.push(details);
    }
    if (changed) {
      this.shownId = currentId;
      this.saveGroups();
    }
    this.exercises.replaceChildren(...blocks);
  }

  private exerciseItems(entries: ExerciseIndexEntry[], currentId: string | null, customName: string | null): HTMLElement[] {
    const doc = this.exercises.ownerDocument;
    const items: HTMLElement[] = [];
    for (const e of entries) {
      const li = doc.createElement('li');
      li.setAttribute('role', 'option');
      li.tabIndex = 0;
      li.dataset.id = e.id;
      li.title = e.id;
      li.textContent = e.title;
      const isCurrent = customName === null && e.id === currentId;
      li.setAttribute('aria-selected', String(isCurrent));
      onActivate(li, () => {
        if (!isCurrent) this.handlers.onExercise(e.id);
      });
      items.push(li);
    }
    return items;
  }

  setFiles(files: ExerciseFile[], activePath: string): void {
    const doc = this.files.ownerDocument;
    this.files.replaceChildren(...files.map((file) => {
      const li = doc.createElement('li');
      li.tabIndex = 0;
      li.dataset.path = file.path;
      li.title = file.readOnly ? `${file.path} (read-only)` : file.path;
      const badge = doc.createElement('span');
      badge.className = 'kind';
      badge.textContent = file.kind === 'instructions' ? 'md' : file.path.split('.').pop()!.toLowerCase();
      li.append(badge, doc.createTextNode(file.path));
      onActivate(li, () => this.handlers.onFile(file));
      return li;
    }));
    this.setActiveFile(activePath);
  }

  setActiveFile(path: string): void {
    for (const li of this.files.querySelectorAll<HTMLElement>('li')) li.setAttribute('aria-current', String(li.dataset.path === path));
  }
}
