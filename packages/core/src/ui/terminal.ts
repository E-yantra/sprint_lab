/**
 * The terminal: a prompt that runs ros2 and mosquitto commands (src/ui/terminal-commands.ts),
 * with history (↑/↓), Tab completion, Ctrl-C to stop the running command,
 * and `clear` / Ctrl-L. One command runs at a time.
 */
import type { Completion } from '../ros/cli/complete';
import type { ConsoleKind } from './log-format';

export interface TerminalIO {
  out(line: string): void;
  err(line: string): void;
  /** Ask for one line at the prompt (secret: not shown, not kept in history); null when cancelled (Ctrl-C). */
  ask?(prompt: string, secret: boolean): Promise<string | null>;
}
export interface TerminalBackend {
  run(line: string, io: TerminalIO, signal: AbortSignal): Promise<number>;
  complete(line: string): Completion;
}

const PROMPT = '$ ';
const MAX_LINES = 2000;
const HINT = 'Type ros2, mosquitto_sub or mosquitto_pub commands here, e.g. ros2 topic list. Tab completes, ↑/↓ recall, Ctrl-C stops.';

export class Terminal {
  readonly element: HTMLElement;
  private readonly outputEl: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly history: string[] = [];
  private historyIndex = 0;
  private running: AbortController | null = null;
  /** A running command waiting for a line (TerminalIO.ask). */
  private asking: { resolve(v: string | null): void; secret: boolean } | null = null;
  private readonly promptEl: HTMLElement;
  /** Stay at the newest output, unless the user scrolled up to read. */
  private follow = true;

  constructor(private readonly backend: TerminalBackend, doc: Document = document, private readonly opts: { hint?: string; label?: string } = {}) {
    this.element = doc.createElement('div');
    this.element.className = 'terminal';
    this.outputEl = doc.createElement('div');
    this.outputEl.className = 'terminal-output';
    this.outputEl.setAttribute('role', 'log');
    this.outputEl.addEventListener('scroll', () => {
      const out = this.outputEl;
      // A hidden tab has no size: its scroll position says nothing about the user.
      if (out.clientHeight > 0) this.follow = out.scrollTop + out.clientHeight >= out.scrollHeight - 4;
    });
    const row = doc.createElement('label');
    row.className = 'terminal-input';
    const prompt = doc.createElement('span');
    prompt.className = 'prompt';
    prompt.textContent = PROMPT;
    this.promptEl = prompt;
    this.input = doc.createElement('input');
    this.input.type = 'text';
    this.input.spellcheck = false;
    this.input.autocomplete = 'off';
    this.input.setAttribute('aria-label', opts.label ?? 'Terminal command');
    row.append(prompt, this.input);
    this.element.append(this.outputEl, row);
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    this.outputEl.addEventListener('click', () => {
      if (!this.element.ownerDocument.getSelection()?.toString()) this.focus();
    });
    this.print(opts.hint ?? HINT, 'hint');
  }

  get busy(): boolean {
    return this.running !== null;
  }

  focus(): void {
    this.input.focus();
  }

  /** Put a command at the prompt, focused and with the caret at its end, for the student to run with Enter. */
  paste(line: string): void {
    this.input.value = line;
    this.historyIndex = this.history.length;
    this.input.focus();
    this.input.setSelectionRange(line.length, line.length);
  }

  async submit(line: string): Promise<void> {
    if (this.running) return;
    this.print(`${PROMPT}${line}`, 'cmd');
    const trimmed = line.trim();
    if (trimmed && this.history.at(-1) !== trimmed) this.history.push(trimmed);
    this.historyIndex = this.history.length;
    if (trimmed === 'clear') {
      this.clear();
      return;
    }
    if (!trimmed) return;
    const ctrl = new AbortController();
    this.running = ctrl;
    this.input.readOnly = true;
    this.element.classList.add('busy');
    try {
      await this.backend.run(trimmed, {
        out: (l) => this.print(l, 'out'),
        err: (l) => this.print(l, 'err'),
        ask: (prompt, secret) => this.ask(prompt, secret, ctrl.signal),
      }, ctrl.signal);
    } catch (err) {
      this.print(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      this.endAsk(null);
      this.running = null;
      this.input.readOnly = false;
      this.element.classList.remove('busy');
    }
  }

  interrupt(): void {
    if (!this.running) return;
    this.print('^C', 'cmd');
    this.endAsk(null);
    this.running.abort();
  }

  private ask(prompt: string, secret: boolean, signal: AbortSignal): Promise<string | null> {
    if (signal.aborted) return Promise.resolve(null);
    this.print(prompt, 'out');
    return new Promise((resolve) => {
      this.asking = { resolve, secret };
      this.promptEl.textContent = secret ? '🔒 ' : '> ';
      this.input.type = secret ? 'password' : 'text';
      this.input.value = '';
      this.input.readOnly = false;
      this.input.focus();
    });
  }

  private endAsk(value: string | null): void {
    const a = this.asking;
    if (!a) return;
    this.asking = null;
    this.promptEl.textContent = PROMPT;
    this.input.type = 'text';
    this.input.value = '';
    this.input.readOnly = this.running !== null;
    a.resolve(value);
  }

  clear(): void {
    this.outputEl.replaceChildren();
  }

  /** Call when the terminal becomes visible (tab shown, window moved): jump to the newest output if following. */
  reveal(): void {
    if (this.follow) this.outputEl.scrollTop = this.outputEl.scrollHeight;
  }

  /** A ROS log line between command output; log lines can be hidden. */
  log(kind: ConsoleKind, text: string): void {
    this.print(text, `log ${kind}`);
  }

  /** Program output (stdout, stderr) and runtime notices; the Logs toggle never hides them. */
  output(stream: 'out' | 'err' | 'system', text: string): void {
    this.queueOutput(text, `prog ${stream}`);
  }

  setLogsVisible(visible: boolean): void {
    this.element.classList.toggle('hide-logs', !visible);
    if (visible) this.reveal();
  }

  get logsVisible(): boolean {
    return !this.element.classList.contains('hide-logs');
  }

  text(): string {
    this.flushOutput();
    return [...this.outputEl.children].map((c) => c.textContent).join('\n');
  }

  private onKey(e: KeyboardEvent): void {
    const ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'c') {
      if (this.running) {
        e.preventDefault();
        this.interrupt();
      } else if (this.input.selectionStart === this.input.selectionEnd) {
        e.preventDefault();
        this.print(`${PROMPT}${this.input.value}^C`, 'cmd');
        this.input.value = '';
      }
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      this.clear();
      return;
    }
    if (this.asking) {
      if (e.key === 'Enter') {
        e.preventDefault();
        const value = this.input.value;
        this.print(this.asking.secret ? '(hidden)' : value, 'cmd');
        this.endAsk(value);
      }
      return;
    }
    if (this.running) {
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const line = this.input.value;
      this.input.value = '';
      void this.submit(line);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.historyIndex > 0) this.setInput(this.history[(this.historyIndex -= 1)]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (this.historyIndex < this.history.length) this.setInput(this.history[(this.historyIndex += 1)] ?? '');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const result = this.backend.complete(this.input.value);
      this.setInput(result.line);
      if (result.options.length > 0) this.print(result.options.join('  '), 'hint');
    }
  }

  private setInput(value: string): void {
    this.input.value = value;
    this.input.setSelectionRange(value.length, value.length);
  }

  /** Program output waiting for the next frame: a print loop must not force one layout per line. */
  private pending: Array<[string, string]> = [];
  private skipped = 0;
  private flushQueued = false;

  private queueOutput(text: string, kind: string): void {
    for (const line of text.split('\n')) this.pending.push([line, kind]);
    if (this.pending.length >= MAX_LINES) {
      const drop = this.pending.length - (MAX_LINES - 1); // leave room for the "skipped" line
      this.pending.splice(0, drop);
      this.skipped += drop;
    }
    if (this.flushQueued) return;
    this.flushQueued = true;
    const win = this.outputEl.ownerDocument.defaultView;
    const later = win?.requestAnimationFrame?.bind(win) ?? ((cb: () => void) => setTimeout(cb, 16));
    later(() => this.flushOutput());
  }

  private flushOutput(): void {
    this.flushQueued = false;
    if (this.pending.length === 0 && this.skipped === 0) return;
    const out = this.outputEl;
    const doc = out.ownerDocument;
    const frag = doc.createDocumentFragment();
    const add = (line: string, kind: string) => {
      const div = doc.createElement('div');
      div.className = kind;
      div.textContent = line;
      frag.append(div);
    };
    if (this.skipped > 0) add(`… ${this.skipped} lines skipped`, 'prog system');
    for (const [line, kind] of this.pending) add(line, kind);
    this.pending = [];
    this.skipped = 0;
    out.append(frag);
    while (out.childElementCount > MAX_LINES) out.firstElementChild!.remove();
    if (this.follow) out.scrollTop = out.scrollHeight;
  }

  private print(text: string, kind: string): void {
    this.flushOutput(); // keep queued program output before this line
    const out = this.outputEl;
    for (const line of text.split('\n')) {
      const div = out.ownerDocument.createElement('div');
      div.className = kind;
      div.textContent = line;
      out.append(div);
    }
    while (out.childElementCount > MAX_LINES) out.firstElementChild!.remove();
    if (this.follow) out.scrollTop = out.scrollHeight;
  }
}
