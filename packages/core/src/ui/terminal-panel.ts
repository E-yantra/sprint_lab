/**
 * The Terminal panel (middle bottom): a TERMINAL bar with Logs, Clear and
 * Undock above one terminal that shows ROS logs and runs ros2 and mosquitto commands.
 * This element is what pops out.
 */
import { setLabel, type IconName } from './icons';
import { Terminal, type TerminalBackend } from './terminal';

export class TerminalPanel {
  readonly element: HTMLElement;
  readonly terminal: Terminal;
  private readonly popButton: HTMLButtonElement;

  constructor(doc: Document, backend: TerminalBackend, handlers: { onPopOutToggle(): void }) {
    const button = (action: string, iconName: IconName, word: string, tip: string) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.dataset.action = action;
      setLabel(b, iconName, word, tip);
      return b;
    };
    this.element = doc.createElement('section');
    this.element.className = 'terminal-panel';
    this.element.setAttribute('aria-label', 'Terminal');
    const bar = doc.createElement('div');
    bar.className = 'panel-bar';
    const title = doc.createElement('span');
    title.className = 'panel-title';
    title.textContent = 'TERMINAL';
    const logs = doc.createElement('label');
    logs.className = 'logs-toggle';
    const box = doc.createElement('input');
    box.type = 'checkbox';
    box.checked = true;
    box.dataset.action = 'logs';
    logs.append(box, doc.createTextNode('Logs'));
    const clear = button('clear', 'clear', 'Clear', 'Clear the terminal');
    this.popButton = button('popout', 'undock', 'Undock', 'Open the terminal in its own window');
    bar.append(title, logs, clear, this.popButton);
    this.terminal = new Terminal(backend, doc);
    this.element.append(bar, this.terminal.element);
    box.addEventListener('change', () => this.terminal.setLogsVisible(box.checked));
    clear.addEventListener('click', () => this.terminal.clear());
    this.popButton.addEventListener('click', () => handlers.onPopOutToggle());
  }

  setPoppedOut(out: boolean): void {
    if (out) setLabel(this.popButton, 'dock', 'Dock', 'Put the terminal back in the page');
    else setLabel(this.popButton, 'undock', 'Undock', 'Open the terminal in its own window');
  }

  onMoved(): void {
    this.terminal.reveal();
  }
}
