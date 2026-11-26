/**
 * Under the serial monitor, for eLSI-Sprint exercises:
 *  - CHECKS (Task 0, firmware.checks): a list that ticks itself while the
 *    program runs, and "Check my code", which runs the program from the top
 *    while pressing the buttons itself, then gives the verdict.
 *  - RUN (graded tasks, firmware.submission): how much of the run is
 *    recorded, and whether the END box was reached (Task 2).
 */
import type { CheckItem } from '../firmware/checks';

const MARK: Record<CheckItem['state'], string> = { pass: '✓', fail: '✗', waiting: '○' };

/** task_1a -> Task 1A, task_2_finale -> Task 2 Finale. */
export function taskLabel(task: string): string {
  return task.split('_').map((w, i) => (i === 0 ? 'Task' : /^\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
}

export interface ChecksHandlers {
  /** Run the program from the top with the automatic button presses. */
  onCheck(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

export class ChecksPanel {
  readonly element: HTMLElement;
  private readonly list: HTMLElement;
  private readonly status: HTMLElement;
  private readonly button: HTMLButtonElement;

  constructor(private readonly doc: Document, handlers: ChecksHandlers) {
    this.element = el(doc, 'section', { class: 'task-panel checks-panel', 'aria-label': 'Checks' });
    const bar = el(doc, 'div', { class: 'panel-bar' });
    this.button = el(doc, 'button', { type: 'button', 'data-action': 'check-code' }, 'Check my code');
    this.button.addEventListener('click', () => handlers.onCheck());
    this.status = el(doc, 'span', { class: 'panel-note', 'aria-live': 'polite' }, 'Ticks itself while your program runs');
    bar.append(el(doc, 'span', { class: 'panel-title' }, 'CHECKS'), this.status, this.button);
    this.list = el(doc, 'ul', { class: 'check-list' });
    this.element.append(bar, this.list);
  }

  show(items: CheckItem[]): void {
    const rows = items.map((i) => {
      const li = el(this.doc, 'li', { class: `check ${i.state}`, 'data-check': i.id });
      li.append(el(this.doc, 'span', { class: 'check-mark', 'aria-hidden': 'true' }, MARK[i.state]));
      const text = el(this.doc, 'span', { class: 'check-text' });
      text.append(el(this.doc, 'span', { class: 'check-label' }, i.label));
      if (i.detail) text.append(el(this.doc, 'span', { class: 'check-detail' }, i.detail));
      li.append(text);
      li.setAttribute('aria-label', `${i.label}: ${i.state === 'pass' ? 'passed' : i.state === 'fail' ? 'failed' : 'not yet'}${i.detail ? `, ${i.detail}` : ''}`);
      return li;
    });
    this.list.replaceChildren(...rows);
  }

  /** While the participant's own run goes: how many checks pass so far. */
  setLive(passed: number, total: number, running: boolean): void {
    if (!running && passed === 0) {
      this.status.textContent = 'Ticks itself while your program runs';
      return;
    }
    this.status.textContent = passed === total ? `All ${total} checks passed 🎉` : `${passed} of ${total} checks passed so far`;
  }

  /** A one-off message in the status line. */
  say(text: string): void {
    this.status.textContent = text;
  }

  /** While "Check my code" runs: `remaining` seconds, or null when it is over (with the verdict). */
  setChecking(remaining: number | null, verdict?: { passed: number; total: number }): void {
    this.button.disabled = remaining !== null;
    if (remaining !== null) this.status.textContent = `Checking… ${Math.ceil(remaining)} s (the checker presses the buttons)`;
    else if (verdict) this.status.textContent = verdict.passed === verdict.total ? `All ${verdict.total} checks passed 🎉` : `${verdict.passed} of ${verdict.total} checks passed`;
    else this.status.textContent = 'Ticks itself while your program runs';
  }
}

/**
 * RUN (graded tasks): how much of the current run is logged, and (Task 2) whether the robot reached
 * the END box. Submitting is not here: the grading portal's API sends the run (see
 * docs/grading-portal-handoff.md).
 */
export class SubmissionPanel {
  readonly element: HTMLElement;
  private readonly logStatus: HTMLElement;
  private readonly goal: HTMLElement;

  constructor(doc: Document, task: string) {
    this.element = el(doc, 'section', { class: 'task-panel submission-panel', 'aria-label': 'Run' });
    const bar = el(doc, 'div', { class: 'panel-bar' });
    bar.append(el(doc, 'span', { class: 'panel-title' }, 'RUN'), el(doc, 'span', { class: 'panel-note' }, taskLabel(task)));
    const body = el(doc, 'div', { class: 'submission-body' });
    this.logStatus = el(doc, 'p', { class: 'submission-log', 'aria-live': 'polite' }, 'No run yet. Press Build & Run.');
    this.goal = el(doc, 'p', { class: 'submission-goal', 'aria-live': 'polite' });
    this.goal.hidden = true;
    body.append(this.logStatus, this.goal);
    this.element.append(bar, body);
  }

  /** `goal`: e.g. whether the robot reached the END box in this run (shown under the log line). */
  setLog(seconds: number, rows: number, running: boolean, goal?: { reached: boolean; text: string }): void {
    this.logStatus.textContent = rows
      ? `${running ? 'Running' : 'Last run'}: ${seconds.toFixed(1)} s of simulated time recorded.`
      : 'No run yet. Press Build & Run.';
    this.goal.hidden = !goal || rows === 0;
    if (goal) {
      this.goal.textContent = goal.text;
      this.goal.classList.toggle('reached', goal.reached);
    }
  }
}
