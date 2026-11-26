/**
 * Pop-out windows: move a live element (the 3D view or the Code area) into
 * its own browser window and back, in the same page session. Nothing reloads:
 * listeners, editor state and the WebGL context move with the element.
 */

export interface PopOutOptions {
  /** window.open name, so a second click reuses the window. */
  name: string;
  title: string;
  width: number;
  height: number;
  /** Text of the bar left where the element was. */
  awayText: string;
  /** Called after every move; `win` is the window the element lives in now. */
  onMoved(win: Window): void;
}

const WATCH_MS = 500;

export class PopOut {
  private popup: Window | null = null;
  private watch: ReturnType<typeof setInterval> | null = null;
  private readonly placeholder: HTMLElement;

  constructor(private readonly host: Window, private readonly element: HTMLElement, private readonly opts: PopOutOptions) {
    const doc = host.document;
    this.placeholder = doc.createElement('div');
    this.placeholder.className = 'popout-away';
    const text = doc.createElement('span');
    text.textContent = opts.awayText;
    const back = doc.createElement('button');
    back.type = 'button';
    back.textContent = 'Bring back';
    back.addEventListener('click', () => this.dock());
    this.placeholder.append(text, back);
    host.addEventListener('pagehide', () => {
      if (this.popup && !this.popup.closed) this.popup.close();
    });
  }

  get isOut(): boolean {
    return this.popup !== null;
  }

  get window(): Window {
    return this.popup ?? this.host;
  }

  open(): boolean {
    if (this.popup) {
      this.popup.focus();
      return true;
    }
    let win: Window | null = null;
    try {
      win = this.host.open('', this.opts.name, `popup,width=${this.opts.width},height=${this.opts.height}`);
    } catch {
      win = null;
    }
    if (!win) return false;
    const doc = win.document;
    const viewport = doc.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1';
    const styles = [...this.host.document.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style')].map((node) => {
      const copy = doc.importNode(node, true);
      // The pop-up's URL is about:blank: give stylesheet links absolute addresses.
      if (node.tagName === 'LINK') copy.setAttribute('href', (node as HTMLLinkElement).href);
      return copy;
    });
    doc.head.replaceChildren(viewport, ...styles);
    doc.title = this.opts.title; // after the head is rebuilt, or the <title> is lost
    doc.body.className = 'popout-window';
    this.element.replaceWith(this.placeholder);
    doc.body.replaceChildren(this.element);
    this.element.classList.add('popped');
    this.popup = win;
    const back = () => this.dock();
    win.addEventListener('pagehide', back);
    win.addEventListener('beforeunload', back);
    this.watch = setInterval(() => {
      if (win!.closed) this.dock();
    }, WATCH_MS);
    this.opts.onMoved(win);
    return true;
  }

  dock(): void {
    const win = this.popup;
    if (!win) return;
    this.popup = null;
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
    this.element.classList.remove('popped');
    this.placeholder.replaceWith(this.element);
    this.opts.onMoved(this.host);
    if (!win.closed) win.close();
  }
}
