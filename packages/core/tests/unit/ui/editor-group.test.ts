// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import { CodeStore } from '../../../src/ui/code-store';
import { EditorGroup, LOADING, RUN_NONE, type FileEditor } from '../../../src/ui/editor-group';
import { memoryStorage } from '../../helpers';

class FakeEditor implements FileEditor {
  text = '';
  path = '';
  readOnly = false;
  opened: Array<[string, string, boolean]> = [];
  closed: string[] = [];
  readonly listeners = new Set<(t: string, p: string) => void>();
  remount = vi.fn();
  focus = vi.fn();
  markError = vi.fn();
  closeAll = vi.fn(() => { this.path = ''; this.text = ''; });
  open(path: string, text: string, readOnly: boolean) { this.opened.push([path, text, readOnly]); this.path = path; this.text = text; this.readOnly = readOnly; }
  close(path: string) { this.closed.push(path); }
  setText(t: string) { this.text = t; for (const l of this.listeners) l(t, this.path); }
  onChange(cb: (t: string, p: string) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
}

let editor: FakeEditor;
let storage: ReturnType<typeof memoryStorage>;
let download: Mock<(name: string, text: string) => void>;
let onPopOutToggle: Mock<() => void>;
let onActivate: Mock<(path: string) => void>;
let onRun: Mock<() => void>;
let onStop: Mock<() => void>;
let onRetry: Mock<() => void>;
let onPasteCommand: Mock<(command: string) => void>;
let group: EditorGroup;
const HTML = '<h2>Goal</h2><pre><code class="language-python">print("from instructions")\n</code></pre>';
const STARTER = { path: 'main.py', text: 'print("start")\n' };
const tabs = () => [...group.element.querySelectorAll<HTMLElement>('[role="tab"]')];
const tab = (path: string) => group.element.querySelector<HTMLElement>(`[role="tab"][data-tab="${path}"]`)!;
const button = (action: string) => group.element.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
const host = () => group.element.querySelector<HTMLElement>('.editor-host')!;

beforeEach(() => {
  vi.useFakeTimers();
  storage = memoryStorage();
  download = vi.fn();
  onPopOutToggle = vi.fn();
  onActivate = vi.fn();
  onRun = vi.fn();
  onStop = vi.fn();
  onRetry = vi.fn();
  onPasteCommand = vi.fn();
  group = new EditorGroup(document, {
    createEditor: () => (editor = new FakeEditor()), store: new CodeStore(() => storage), download, onPopOutToggle, onActivate, onRun, onStop, onRetry, onPasteCommand,
  });
  document.body.replaceChildren(group.element);
});
afterEach(() => vi.useRealTimers());

it('opens on the Instructions, with the starter as a second tab', () => {
  group.show('03-first-node', HTML, STARTER);
  expect(tabs().map((t) => [t.dataset.tab, t.getAttribute('aria-selected')])).toEqual([['', 'true'], ['main.py', 'false']]);
  expect(tab('').textContent).toBe('Instructions');
  expect(tab('').querySelector('.tab-close')).toBeNull();
  expect(tab('main.py').querySelector('.tab-close')!.getAttribute('aria-label')).toBe('Close main.py');
  expect(group.instructions.id).toBe('instructions');
  expect(group.instructions.hidden).toBe(false);
  expect(group.instructions.querySelector('h2')!.textContent).toBe('Goal');
  expect(host().hidden).toBe(true);
  expect(editor.closeAll).toHaveBeenCalled();
  expect(onActivate).toHaveBeenLastCalledWith('');
});

it('opens the starter (autosaved text first) as an editable tab with Reset and Download', () => {
  storage.setItem('simlab.code.03-first-node:main.py', 'x = 1\n');
  group.show('03-first-node', HTML, STARTER);
  tab('main.py').click();
  expect(editor.opened.at(-1)).toEqual(['main.py', 'x = 1\n', false]);
  expect(group.instructions.hidden).toBe(true);
  expect(host().hidden).toBe(false);
  expect(button('reset').disabled).toBe(false);
  expect(onActivate).toHaveBeenLastCalledWith('main.py');
});

it('opens other files read-only, without Reset or Download for non-Python', () => {
  group.show('ex', HTML, STARTER);
  group.openFile({ path: 'scene.xml', text: '<mujoco/>', readOnly: true });
  expect(editor.opened.at(-1)).toEqual(['scene.xml', '<mujoco/>', true]);
  expect(tabs().map((t) => t.dataset.tab)).toEqual(['', 'main.py', 'scene.xml']);
  expect(button('reset').disabled).toBe(true);
  group.openFile({ path: 'scene.xml', text: '<mujoco/>', readOnly: true });
  expect(tabs()).toHaveLength(3);
});

it('autosaves only the starter, and flushes it when its tab closes; reopening shows the edits', () => {
  group.show('ex', HTML, STARTER);
  tab('main.py').click();
  editor.setText('a = 1\n');
  vi.advanceTimersByTime(450);
  expect(storage.map.get('simlab.code.ex:main.py')).toBe('a = 1\n');
  editor.setText('a = 2\n');
  tab('main.py').querySelector<HTMLElement>('.tab-close')!.click();
  expect(storage.map.get('simlab.code.ex:main.py')).toBe('a = 2\n');
  expect(editor.closed).toEqual(['main.py']);
  expect(group.active).toBe('');
  group.openFile({ path: 'main.py', text: 'print("start")\n', readOnly: false });
  expect(editor.opened.at(-1)).toEqual(['main.py', 'a = 2\n', false]);
  group.openFile({ path: 'notes.md', text: '', readOnly: true });
  editor.setText('typed into a read-only file by code');
  vi.advanceTimersByTime(450);
  expect(storage.map.has('simlab.code.ex:notes.md')).toBe(false);
});

it('Copy to editor puts instruction code into the starter, and is absent without one', () => {
  group.show('ex', HTML, STARTER);
  const copy = group.instructions.querySelector<HTMLButtonElement>('button.copy-code')!;
  expect(copy.textContent).toBe('Copy');
  expect(copy.title).toBe('Copy this code into the editor');
  copy.click();
  expect(group.active).toBe('main.py');
  expect(editor.text).toBe('print("from instructions")\n');
  group.show('other', HTML, null);
  expect(group.instructions.querySelector('button.copy-code')).toBeNull();
  expect(tabs().map((t) => t.dataset.tab)).toEqual(['']);
});

it('a new exercise saves pending edits of the previous one first', () => {
  group.show('ex', HTML, STARTER);
  tab('main.py').click();
  editor.setText('pending\n');
  group.show('next', '<p>next</p>', null);
  expect(storage.map.get('simlab.code.ex:main.py')).toBe('pending\n');
});

it('Reset to starter, Download .py, Pop out and window moves', () => {
  group.show('ex', HTML, STARTER);
  expect(['run', 'stop', 'reset', 'popout'].map((a) => button(a).textContent))
    .toEqual(['Run', 'Stop', 'Reset', 'Undock']);
  // eLSI-Sprint: no download buttons (submissions go to the grading server).
  expect(group.element.querySelector('[data-action="download"]')).toBeNull();
  expect(button('reset').title).toBe('Reset to the starter code');
  tab('main.py').click();
  editor.setText('changed\n');
  button('reset').click();
  expect(editor.text).toBe('print("start")\n');
  button('popout').click();
  expect(onPopOutToggle).toHaveBeenCalled();
  group.setPoppedOut(true);
  expect(button('popout').textContent).toBe('Dock');
  expect(button('popout').title).toBe('Put the editor back in the page');
  group.onMoved();
  expect(editor.remount).toHaveBeenCalled();
});

it('keeps starter edits when its tab closes even if browser storage is blocked', () => {
  const blocked = new EditorGroup(document, {
    createEditor: () => (editor = new FakeEditor()),
    store: new CodeStore(() => { throw new Error('SecurityError'); }),
    download, onPopOutToggle, onActivate, onRun, onStop, onRetry,
  });
  document.body.replaceChildren(blocked.element);
  blocked.show('ex', HTML, STARTER);
  blocked.openFile({ path: 'main.py', text: STARTER.text, readOnly: false });
  editor.setText('x = 42\n');
  blocked.closeTab('main.py');
  blocked.openFile({ path: 'main.py', text: STARTER.text, readOnly: false });
  expect(editor.opened.at(-1)).toEqual(['main.py', 'x = 42\n', false]);
});

const notice = () => group.element.querySelector<HTMLElement>('.editor-notice')!;

it('Run is enabled only when Python is ready and the exercise has a starter; Stop only while running', () => {
  group.show('03-first-node', HTML, STARTER);
  group.setPython('loading');
  expect(button('run').disabled).toBe(true);
  expect(button('run').title).toBe(LOADING);
  group.setPython('ready');
  expect(button('run').disabled).toBe(false);
  expect(button('run').title).toBe('Run main.py');
  expect(button('stop').disabled).toBe(true);
  button('run').click();
  expect(onRun).toHaveBeenCalledTimes(1);
  group.setPython('running');
  expect(button('run').disabled).toBe(true);
  expect(button('stop').disabled).toBe(false);
  button('stop').click();
  expect(onStop).toHaveBeenCalledTimes(1);
  group.setPython('stopping');
  expect(button('stop').disabled).toBe(true);
  group.show('01-hello-arm', HTML, null);
  group.setPython('ready');
  expect(button('run').disabled).toBe(true);
  expect(button('run').title).toBe(RUN_NONE);
});

it('explains in a notice why Python cannot run, with Retry after a failed download', () => {
  group.show('03-first-node', HTML, STARTER);
  group.setPython('unavailable', 'Python needs a secure page.');
  expect(notice().hidden).toBe(false);
  expect(notice().textContent).toContain('Python needs a secure page.');
  expect(notice().querySelector<HTMLButtonElement>('[data-action="retry"]')!.hidden).toBe(true);
  group.setPython('failed', 'HTTP 404');
  expect(notice().textContent).toContain('Python could not load: HTTP 404');
  const retry = notice().querySelector<HTMLButtonElement>('[data-action="retry"]')!;
  expect(retry.hidden).toBe(false);
  retry.click();
  expect(onRetry).toHaveBeenCalledTimes(1);
  group.setPython('ready');
  expect(notice().hidden).toBe(true);
  group.show('01-hello-arm', HTML, null);
  group.setPython('unavailable', 'Python needs a secure page.');
  expect(notice().hidden).toBe(true);
});

it('gives the starter\'s current text for Run, edits included', () => {
  group.show('03-first-node', HTML, STARTER);
  expect(group.starterCode()).toEqual({ path: 'main.py', text: 'print("start")\n' });
  tab('main.py').click();
  editor.setText('print("edited")\n');
  expect(group.starterCode()).toEqual({ path: 'main.py', text: 'print("edited")\n' });
  group.show('01-hello-arm', HTML, null);
  expect(group.starterCode()).toBeNull();
});

it('shows an error by opening its file and marking the line', () => {
  group.show('03-first-node', HTML, STARTER);
  group.showError({ path: 'helper.py', text: 'x = 1\n', readOnly: true }, 3);
  expect(group.active).toBe('helper.py');
  expect(editor.markError).toHaveBeenLastCalledWith('helper.py', 3);
  group.showError({ path: 'main.py', text: 'ignored', readOnly: false }, 1);
  expect(editor.opened.at(-1)).toEqual(['main.py', 'print("start")\n', false]);
  expect(editor.markError).toHaveBeenLastCalledWith('main.py', 1);
});

it('a button beside each terminal command in the instructions pastes it into the terminal', () => {
  const block = 'ros2 node list\nros2 topic hz /joint_states\nSetting parameter failed: x\nmosquitto_sub -t pacbot/#\n';
  group.show('05', `<pre><code>${block}</code></pre><p>Run <code>ros2 param dump /param_waver</code>, `
    + '<code>ros2 param get &lt;node&gt; x</code> or <code>print(1)</code>.</p>'
    + '<pre><code class="language-python">import os  # ros2 node list\n</code></pre>', STARTER);
  const buttons = [...group.instructions.querySelectorAll<HTMLButtonElement>('button.paste-cmd')];
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    'Paste into the terminal: ros2 node list',
    'Paste into the terminal: ros2 topic hz /joint_states',
    'Paste into the terminal: mosquitto_sub -t pacbot/#',
    'Paste into the terminal: ros2 param dump /param_waver',
  ]);
  expect(buttons.every((b) => b.title === 'Paste into the terminal')).toBe(true);
  buttons[1].click();
  expect(onPasteCommand).toHaveBeenCalledWith('ros2 topic hz /joint_states');
  // The block reads (and copies) as before: the buttons carry no text.
  expect(group.instructions.querySelector('pre code')!.textContent).toBe(block);
});

// ---- Graded tasks: copy and paste locked ----

/** A clipboard event (jsdom has no ClipboardEvent) carrying `text`; returns whether it went through. */
function clip(target: Element, type: 'copy' | 'cut' | 'paste', text = ''): boolean {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: () => text } });
  return target.dispatchEvent(e);
}

const CPP_HTML = '<p>Read it</p><pre><code class="language-cpp">analogWrite(6, 128);\n</code></pre>';
const INO = { path: 'main.ino', text: 'void setup() {}\n' };

it('locked: no Copy buttons, an agent notice, and copying the instructions is refused', () => {
  group.setLanguage('cpp');
  group.setLocked(true);
  group.show('task1/1a', CPP_HTML, INO);
  expect(group.element.classList.contains('locked')).toBe(true);
  expect(group.instructions.querySelector('.copy-code')).toBeNull();
  expect(group.instructions.querySelector('.agent-notice')?.textContent).toMatch(/academic integrity/);
  expect(clip(group.instructions.querySelector('code')!, 'copy', 'analogWrite')).toBe(false);
  expect(group.element.querySelector<HTMLElement>('.lock-note')!.hidden).toBe(false);
});

it('locked: pasting into the editor works only for text copied inside it', () => {
  group.setLanguage('cpp');
  group.setLocked(true);
  group.show('task1/1a', CPP_HTML, INO);
  expect(clip(host(), 'paste', 'from the internet')).toBe(false);
  expect(clip(host(), 'copy', 'my own line\r\n')).toBe(true);
  expect(clip(host(), 'paste', 'my own line\n')).toBe(true);
  expect(clip(host(), 'paste', 'something else')).toBe(false);
  const drop = new Event('drop', { bubbles: true, cancelable: true });
  expect(host().dispatchEvent(drop)).toBe(false);
});

it('unlocked exercises keep Copy buttons and free copy/paste', () => {
  group.setLanguage('cpp');
  group.setLocked(true);
  group.setLocked(false);
  group.show('ex', CPP_HTML, INO);
  expect(group.instructions.querySelector('.copy-code')).not.toBeNull();
  expect(group.instructions.querySelector('.agent-notice')).toBeNull();
  expect(clip(group.instructions.querySelector('code')!, 'copy', 'x')).toBe(true);
  expect(clip(host(), 'paste', 'from the internet')).toBe(true);
});
