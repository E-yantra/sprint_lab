/** Error banner over the 3D view. Messages are text (MuJoCo / YAML errors keep their line breaks). */
export class ErrorBanner {
  constructor(private readonly el: HTMLElement) {
    el.hidden = true;
  }

  show(message: string, action?: { label: string; run(): void }): void {
    const pre = document.createElement('pre');
    pre.textContent = message;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'dismiss';
    close.setAttribute('aria-label', 'Dismiss');
    close.textContent = '×';
    close.addEventListener('click', () => this.clear());
    this.el.replaceChildren(close, pre);
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        this.clear();
        action.run();
      });
      this.el.append(btn);
    }
    this.el.hidden = false;
  }

  clear(): void {
    this.el.hidden = true;
    this.el.replaceChildren();
  }

  get visible(): boolean {
    return !this.el.hidden;
  }
}
