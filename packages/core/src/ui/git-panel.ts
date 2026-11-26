/**
 * The GIT tab (bottom panel): a terminal that runs Git on the linked folder (src/git/git-shell.ts,
 * loaded on first use so isomorphic-git stays out of the main bundle).
 */
import type { DirLike } from '../git/folder-fs';
import type { GitShell } from '../git/git-shell';
import { setLabel } from './icons';
import { Terminal, type TerminalBackend, type TerminalIO } from './terminal';

const TOKEN_KEY = 'simlab.githubToken';
const NAME_KEY = 'simlab.gitName';
const EMAIL_KEY = 'simlab.gitEmail';
const HINT = 'Git on your linked folder. Type git help for the commands (git login, git clone, git status, git commit -am "message", git push…). ↑/↓ recall, Ctrl-C stops.';

export interface GitPanelHost {
  folder(): DirLike | null;
  onFilesChanged(paths: string[] | 'all'): Promise<void>;
  afterClone(): Promise<number>;
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: kept for this visit only (the shell asks again next time).
  }
}

/** Where the relay to github.com is: VITE_GIT_RELAY, else <site>/git-relay. */
export function relayUrl(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GIT_RELAY;
  return (env || new URL('git-relay', document.baseURI).href).replace(/\/$/, '');
}

export class GitPanel {
  readonly element: HTMLElement;
  readonly terminal: Terminal;
  private shell: Promise<GitShell> | null = null;
  private memoryToken: string | null = null;

  constructor(doc: Document, private readonly host: GitPanelHost) {
    this.element = doc.createElement('section');
    this.element.className = 'git-pane';
    this.element.setAttribute('aria-label', 'Git');
    const bar = doc.createElement('div');
    bar.className = 'panel-bar';
    const title = doc.createElement('span');
    title.className = 'panel-title';
    title.textContent = 'GIT · linked folder';
    const clear = doc.createElement('button');
    clear.type = 'button';
    clear.dataset.action = 'git-clear';
    setLabel(clear, 'clear', 'Clear', 'Clear the Git terminal');
    bar.append(title, clear);
    const backend: TerminalBackend = {
      run: async (line: string, io: TerminalIO, signal: AbortSignal) => (await this.load()).run(line, io, signal),
      complete: (line: string) => {
        const w = line.trimStart().split(/\s+/);
        if (w.length === 1 && 'git'.startsWith(w[0]) && w[0] !== 'git') return { line: 'git ', options: [] };
        return { line, options: [] };
      },
    };
    this.terminal = new Terminal(backend, doc, { hint: HINT, label: 'Git command' });
    clear.addEventListener('click', () => this.terminal.clear());
    this.element.append(bar, this.terminal.element);
  }

  private load(): Promise<GitShell> {
    this.shell ??= import('../git/git-shell').then(({ GitShell }) => new GitShell({
      folder: () => this.host.folder(),
      relay: relayUrl,
      token: {
        get: () => stored(TOKEN_KEY) ?? this.memoryToken,
        set: (t) => {
          this.memoryToken = t;
          store(TOKEN_KEY, t);
        },
      },
      identity: {
        get: () => ({ name: stored(NAME_KEY) ?? undefined, email: stored(EMAIL_KEY) ?? undefined }),
        set: (key, value) => store(key === 'name' ? NAME_KEY : EMAIL_KEY, value),
      },
      onFilesChanged: (p) => this.host.onFilesChanged(p),
      afterClone: () => this.host.afterClone(),
    }));
    return this.shell;
  }
}
