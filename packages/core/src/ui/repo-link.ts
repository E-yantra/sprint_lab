/**
 * MY CODE's "GitHub repo" box: the participant pastes their team's repository address once
 * (the "Start here" page explains getting one), and it stays a link in the Explorer, one click
 * from the code. Kept in this browser only; nothing is sent anywhere, and only github.com
 * repository addresses are accepted (a pasted address never becomes a javascript: or other link).
 */
const KEY = 'simlab.githubRepo';

/** https://github.com/<owner>/<repo>, from what a participant may paste (with .git, a trailing /, or a path inside). */
export function normalizeRepoUrl(text: string): string | null {
  const m = /^\s*(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/.*)?\s*$/.exec(text);
  if (!m || m[2] === '.' || m[2] === '..') return null;
  return `https://github.com/${m[1]}/${m[2]}`;
}

/**
 * No address yet: an "Add GitHub repo" button; clicking it opens a box to paste the address
 * (Save / Cancel; Enter and Escape work too). With an address: "Open <repo> on GitHub" and Remove.
 */
export class RepoLink {
  readonly element: HTMLElement;
  private readonly addButton: HTMLButtonElement;
  private readonly form: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly saved: HTMLElement;
  private readonly link: HTMLAnchorElement;
  private readonly message: HTMLElement;

  constructor(doc: Document, private readonly storage: Storage | null) {
    const button = (text: string, action: string, cls = '') => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.dataset.action = action;
      if (cls) b.className = cls;
      return b;
    };
    this.element = doc.createElement('div');
    this.element.className = 'repo-link';
    const title = doc.createElement('span');
    title.className = 'repo-link-title';
    title.textContent = 'GitHub repo';
    this.addButton = button('＋ Add GitHub repo', 'repo-add', 'repo-link-add');
    this.form = doc.createElement('div');
    this.form.className = 'repo-link-form';
    this.input = doc.createElement('input');
    this.input.type = 'url';
    this.input.placeholder = 'https://github.com/eYantra-classroom/es2_1234';
    this.input.spellcheck = false;
    this.input.autocomplete = 'off';
    this.input.dataset.field = 'github-repo';
    this.input.setAttribute('aria-label', "Your team's GitHub repository address");
    const save = button('Save', 'repo-save', 'repo-link-save');
    const cancel = button('Cancel', 'repo-cancel');
    const formButtons = doc.createElement('div');
    formButtons.className = 'repo-link-buttons';
    formButtons.append(save, cancel);
    this.form.append(this.input, formButtons);
    this.saved = doc.createElement('div');
    this.saved.className = 'repo-link-saved';
    this.link = doc.createElement('a');
    this.link.className = 'repo-link-open';
    this.link.target = '_blank';
    this.link.rel = 'noopener noreferrer';
    const remove = button('Remove', 'repo-remove', 'repo-link-remove');
    remove.title = 'Forget this address in this browser (the repository itself is not touched)';
    this.saved.append(this.link, remove);
    this.message = doc.createElement('p');
    this.message.className = 'repo-link-message';
    this.message.hidden = true;
    this.element.append(title, this.addButton, this.form, this.saved, this.message);
    this.addButton.addEventListener('click', () => this.edit());
    save.addEventListener('click', () => this.set(this.input.value));
    cancel.addEventListener('click', () => this.show(this.read()));
    remove.addEventListener('click', () => this.set(''));
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.set(this.input.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.show(this.read());
      }
    });
    this.show(this.read());
  }

  private read(): string | null {
    try {
      return normalizeRepoUrl(this.storage?.getItem(KEY) ?? '');
    } catch {
      return null;
    }
  }

  private edit(): void {
    this.addButton.hidden = true;
    this.saved.hidden = true;
    this.form.hidden = false;
    this.input.value = '';
    this.message.hidden = true;
    this.input.focus();
  }

  private set(text: string): void {
    if (text.trim() === '') {
      try {
        this.storage?.removeItem(KEY);
      } catch {
        // storage blocked: nothing to forget
      }
      this.show(null);
      return;
    }
    const url = normalizeRepoUrl(text);
    if (!url) {
      this.message.textContent = 'That is not a GitHub repository address. Copy it from your repository page, e.g. https://github.com/eYantra-classroom/es2_1234';
      this.message.hidden = false;
      return;
    }
    try {
      this.storage?.setItem(KEY, url);
    } catch {
      // storage blocked: the link still works until the page closes
    }
    this.show(url);
  }

  private show(url: string | null): void {
    this.message.hidden = true;
    this.form.hidden = true;
    this.addButton.hidden = url !== null;
    this.saved.hidden = url === null;
    if (url) {
      this.link.href = url;
      this.link.textContent = `${url.split('/').pop()} on GitHub ↗`;
      this.link.title = url;
    } else {
      this.link.removeAttribute('href');
      this.link.textContent = '';
    }
  }
}
