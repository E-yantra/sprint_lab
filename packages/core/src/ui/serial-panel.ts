/**
 * The panels C exercises use instead of the terminal and the controls pane:
 *  - BottomPanel, under the editor: the TERMINAL for other exercises, BUILD
 *    OUTPUT (the compiler's messages) for C ones. No tabs: one or the other.
 *  - SerialMonitor, under the 3D view (in place of the controls pane): the
 *    program's Serial/printf output and a line to send to Serial.read(), like
 *    the Arduino IDE's, with Restart (the board's reset button) and Pause.
 *    What the sensors read is visible only if the program prints it, as on the
 *    real robot.
 */
import { setLabel } from './icons';

const MAX_LINES = 5000;
const ENDINGS: Array<[string, string]> = [['\n', 'Newline'], ['', 'No line ending'], ['\r', 'Carriage return'], ['\r\n', 'Both NL & CR']];

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, string>, text?: string) => HTMLElementTagNameMap[K];

function maker(doc: Document): El {
  return (tag, attrs = {}, text) => {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  };
}

function appendLine(doc: Document, out: HTMLElement, kind: string, text: string, stamp?: string): HTMLElement {
  const div = doc.createElement('div');
  div.className = `line ${kind}`;
  if (stamp !== undefined) {
    const t = doc.createElement('span');
    t.className = 'stamp';
    t.textContent = stamp;
    div.append(t);
  }
  div.append(doc.createTextNode(text));
  out.append(div);
  while (out.childElementCount > MAX_LINES) out.firstElementChild!.remove();
  return div;
}

/** Under the editor: the terminal, or BUILD OUTPUT for C exercises. */
export class BottomPanel {
  readonly element: HTMLElement;
  private readonly terminal: HTMLElement;
  private readonly buildPane: HTMLElement;
  private readonly buildOut: HTMLElement;
  private firmware = false;
  private terminalAway = false;
  /** The GIT tab is shown (instead of the terminal / build output). */
  private onGit = false;
  private readonly tabs: { main: HTMLButtonElement; git: HTMLButtonElement } | null = null;

  constructor(private readonly doc: Document, terminal: HTMLElement, private readonly git: HTMLElement | null = null) {
    const el = maker(doc);
    this.terminal = terminal;
    this.element = el('section', { class: 'bottom-panel', 'aria-label': 'Terminal or build output' });
    if (git) {
      const strip = el('div', { class: 'bottom-tabs', role: 'group', 'aria-label': 'Bottom panel' });
      const main = el('button', { type: 'button', 'data-bottom-tab': 'main' });
      const gitTab = el('button', { type: 'button', 'data-bottom-tab': 'git' }, 'GIT');
      main.addEventListener('click', () => this.showGit(false));
      gitTab.addEventListener('click', () => this.showGit(true));
      strip.append(main, gitTab);
      this.element.append(strip);
      this.tabs = { main, git: gitTab };
    }
    this.buildPane = el('div', { class: 'build-pane', 'aria-label': 'Build output' });
    const bar = el('div', { class: 'panel-bar' });
    const clear = el('button', { type: 'button', 'data-action': 'clear-build' });
    setLabel(clear, 'clear', 'Clear', 'Clear the build output');
    clear.addEventListener('click', () => this.buildOut.replaceChildren());
    bar.append(el('span', { class: 'panel-title' }, 'BUILD OUTPUT'), el('span', { class: 'panel-note' }, 'clang 8 → WebAssembly · ATmega328P runtime'), clear);
    this.buildOut = el('div', { class: 'build-output', role: 'log', 'aria-label': 'Build output', tabindex: '0' });
    this.buildPane.append(bar, this.buildOut);
    this.element.append(terminal, this.buildPane);
    if (git) this.element.append(git);
    this.render();
  }

  /** Show the GIT tab (true) or the terminal / build output (false). */
  showGit(on: boolean): void {
    this.onGit = on && this.git !== null;
    this.render();
    if (this.onGit) this.git?.querySelector<HTMLInputElement>('.terminal-input input')?.focus();
  }

  /** C exercises show the build output; others the terminal. */
  setFirmware(on: boolean): void {
    this.firmware = on;
    this.render();
  }

  get isFirmware(): boolean {
    return this.firmware;
  }

  /** The terminal element moved to a pop-out window (or back). */
  setTerminalAway(away: boolean): void {
    this.terminalAway = away;
    this.render();
  }

  build(kind: 'info' | 'ok' | 'error', text: string): void {
    for (const l of text.split('\n')) {
      appendLine(this.doc, this.buildOut, /\berror\b/.test(l) && kind !== 'ok' ? 'err' : /\bwarning\b/.test(l) ? 'warn' : kind, l);
    }
    this.buildOut.scrollTop = this.buildOut.scrollHeight;
  }

  private render(): void {
    this.buildPane.hidden = !this.firmware || this.onGit;
    // A popped-out terminal shows in its own window; leave its element alone.
    if (!this.terminalAway) this.terminal.hidden = this.firmware || this.onGit;
    if (this.git) this.git.hidden = !this.onGit;
    if (this.tabs) {
      this.tabs.main.textContent = this.firmware ? 'BUILD OUTPUT' : 'TERMINAL';
      this.tabs.main.setAttribute('aria-pressed', String(!this.onGit));
      this.tabs.git.setAttribute('aria-pressed', String(this.onGit));
    }
  }
}

export interface SerialMonitorHandlers {
  onSend(text: string): void;
  /** The board's reset button: the simulation and the program start again. */
  onRestart(): void;
  onPauseToggle(): void;
}

/** Under the 3D view for C exercises: the program's serial output and input. */
export class SerialMonitor {
  readonly element: HTMLElement;
  private readonly keys: HTMLElement;
  private readonly out: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly send: HTMLButtonElement;
  private readonly autoscroll: HTMLInputElement;
  private readonly stamps: HTMLInputElement;
  private readonly ending: HTMLSelectElement;
  private readonly status: HTMLElement;
  private readonly pauseButton: HTMLButtonElement;
  /** The serial line being printed (output without a newline yet). */
  private openLine: HTMLElement | null = null;
  private startedAt = 0;

  constructor(private readonly doc: Document, private readonly handlers: SerialMonitorHandlers) {
    const el = maker(doc);
    this.element = el('section', { class: 'serial-pane', 'aria-label': 'Serial monitor' });
    const head = el('div', { class: 'panel-bar' });
    this.status = el('span', { class: 'serial-status', role: 'status' });
    const restart = el('button', { type: 'button', 'data-action': 'board-restart' });
    setLabel(restart, 'restart', 'Restart', 'The board\'s reset button: the simulation and your program start again');
    restart.addEventListener('click', () => handlers.onRestart());
    this.pauseButton = el('button', { type: 'button', 'data-action': 'board-pause' });
    this.pauseButton.addEventListener('click', () => handlers.onPauseToggle());
    head.append(el('span', { class: 'panel-title' }, 'SERIAL MONITOR'), this.status, restart, this.pauseButton);

    const bar = el('div', { class: 'panel-bar serial-options' });
    const check = (label: string, checked: boolean, action: string) => {
      const l = el('label', { class: 'logs-toggle' });
      const box = el('input', { type: 'checkbox', 'data-action': action });
      box.checked = checked;
      l.append(box, doc.createTextNode(label));
      return { label: l, box };
    };
    const auto = check('Autoscroll', true, 'autoscroll');
    const stamps = check('Timestamps', false, 'timestamps');
    this.autoscroll = auto.box;
    this.stamps = stamps.box;
    this.ending = el('select', { 'aria-label': 'Line ending', 'data-action': 'ending' });
    for (const [value, label] of ENDINGS) this.ending.append(new Option(label, value));
    const baud = el('span', { class: 'baud', title: 'The simulated UART runs at the speed Serial.begin() sets; the monitor shows whatever arrives.' }, '115200 baud');
    const clear = el('button', { type: 'button', 'data-action': 'clear-serial' });
    setLabel(clear, 'clear', 'Clear', 'Clear the serial monitor');
    clear.addEventListener('click', () => this.clear());
    this.keys = el('span', { class: 'serial-keys' });
    this.setKeys('spark');
    bar.append(auto.label, stamps.label, this.ending, baud, clear, this.keys);

    this.out = el('div', { class: 'serial-output', role: 'log', 'aria-label': 'Serial output', tabindex: '0' });
    const row = el('form', { class: 'serial-input' });
    this.input = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Send to the program', placeholder: 'Message to send to Serial.read() (Enter to send)' });
    this.send = el('button', { type: 'submit', 'data-action': 'send' }, 'Send');
    row.append(this.input, this.send);
    row.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.send.disabled) return;
      this.handlers.onSend(this.input.value + this.ending.value);
      this.echo(this.input.value);
      this.input.value = '';
    });
    this.element.append(head, bar, this.out, row);
    this.setSendable(false);
    this.setPaused(false);
  }

  /** Whether the send box works (a program is running). */
  setSendable(on: boolean): void {
    this.send.disabled = !on;
    this.input.title = on ? '' : 'Run a program to send it serial input';
  }

  /** '' (nothing running), 'running' or 'stuck' (the program has not let time move). */
  /** The keyboard hint: the Spark's joystick and remote, or the Uno breadboard's push buttons. */
  setKeys(board: 'spark' | 'uno'): void {
    if (board === 'uno') {
      this.keys.title = 'The breadboard\'s push buttons, from the keyboard (not while typing in the editor or a text box)';
      this.keys.innerHTML = 'hold <kbd>4</kbd>–<kbd>7</kbd>: buttons D4–D7';
    } else {
      this.keys.title = 'The robot\'s joystick and IR remote, from the keyboard (not while typing in the editor or a text box)';
      this.keys.innerHTML = '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd><kbd>Enter</kbd> joystick · <kbd>0</kbd>–<kbd>9</kbd> remote';
    }
  }

  setStatus(state: '' | 'running' | 'stuck'): void {
    this.status.className = `serial-status${state ? ` ${state}` : ''}`;
    this.status.textContent = state === 'stuck' ? '● not responding' : state === 'running' ? '● running' : '';
  }

  setPaused(paused: boolean): void {
    setLabel(this.pauseButton, paused ? 'play' : 'pause', paused ? 'Resume' : 'Pause', paused ? 'Resume the simulation' : 'Pause the simulation (and the MCU)');
  }

  /** Program output: text as it arrives (lines may come in pieces). */
  serial(stream: 'out' | 'err' | 'system', text: string): void {
    if (stream === 'system' && text.startsWith('▶')) this.startedAt = performance.now();
    if (stream !== 'out') {
      this.openLine = null;
      this.line(stream, text);
      this.scroll();
      return;
    }
    const parts = text.replace(/\r\n?/g, '\n').split('\n');
    parts.forEach((part, i) => {
      if (!this.openLine) this.openLine = this.line('out', '');
      if (part) this.openLine.append(part);
      if (i < parts.length - 1) this.openLine = null;
    });
    this.scroll();
  }

  clear(): void {
    this.out.replaceChildren();
    this.openLine = null;
  }

  private echo(text: string): void {
    this.openLine = null;
    this.line('sent', `→ ${text}`);
    this.scroll(true);
  }

  private line(kind: string, text: string): HTMLElement {
    const stamp = this.stamps.checked ? `${((performance.now() - this.startedAt) / 1000).toFixed(3)} → ` : undefined;
    return appendLine(this.doc, this.out, kind, text, stamp);
  }

  private scroll(force = false): void {
    if (force || this.autoscroll.checked) this.out.scrollTop = this.out.scrollHeight;
  }
}
