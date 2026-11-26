// @vitest-environment jsdom
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type { ExerciseFile } from '../../../src/exercise/files';
import { Explorer } from '../../../src/ui/explorer';

const MARKUP = `<aside id="explorer">
  <button id="explorer-reopen" type="button">»</button>
  <div class="explorer-body"><div class="explorer-head"><span>EXPLORER</span><button id="explorer-toggle" type="button">«</button></div>
  <div id="exercise-list"></div>
  <details id="open-menu"><summary id="open-button">Open</summary>
    <label>.zip file<input id="open-zip" type="file" hidden /></label><label>Folder<input id="open-folder" type="file" hidden /></label>
  </details>
  <ul id="file-list"></ul></div></aside>`;
const ENTRIES = [{ id: '01-hello-arm', title: 'Hello SO-101' }, { id: '02-cube-on-table', title: 'Cube on a Table' }];
const FILES: ExerciseFile[] = [
  { path: 'exercise.md', kind: 'instructions', readOnly: true },
  { path: 'main.py', kind: 'python', readOnly: false },
  { path: 'scene.xml', kind: 'text', readOnly: true },
];

let handlers: { onExercise: Mock<(id: string) => void>; onFile: Mock<(f: ExerciseFile) => void>; onHide: Mock<() => void>; onShow: Mock<() => void> };
let explorer: Explorer;
const items = (list: string) => [...document.querySelectorAll<HTMLElement>(`#${list} li`)];

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = MARKUP;
  handlers = { onExercise: vi.fn(), onFile: vi.fn(), onHide: vi.fn(), onShow: vi.fn() };
  explorer = new Explorer(document.getElementById('explorer')!, handlers);
});

it('lists exercises, highlights the current one and reports other picks', () => {
  explorer.setExercises(ENTRIES, '01-hello-arm', null);
  expect(items('exercise-list').map((li) => [li.textContent, li.dataset.id, li.getAttribute('aria-selected')]))
    .toEqual([['Hello SO-101', '01-hello-arm', 'true'], ['Cube on a Table', '02-cube-on-table', 'false']]);
  items('exercise-list')[0].click();
  expect(handlers.onExercise).not.toHaveBeenCalled();
  items('exercise-list')[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(handlers.onExercise).toHaveBeenCalledWith('02-cube-on-table');
});

it('shows a dropped scene first as Custom, and lets you go back to any exercise', () => {
  explorer.setExercises(ENTRIES, '01-hello-arm', 'door-scene');
  const [custom, first] = items('exercise-list');
  expect(custom.textContent).toBe('Custom: door-scene');
  expect(custom.classList.contains('custom')).toBe(true);
  expect(custom.getAttribute('aria-selected')).toBe('true');
  expect(first.getAttribute('aria-selected')).toBe('false');
  first.click();
  expect(handlers.onExercise).toHaveBeenCalledWith('01-hello-arm');
});

it('lists files with a badge, marks the active one and reports clicks', () => {
  explorer.setFiles(FILES, 'exercise.md');
  expect(items('file-list').map((li) => [li.querySelector('.kind')!.textContent, li.dataset.path, li.getAttribute('aria-current')]))
    .toEqual([['md', 'exercise.md', 'true'], ['py', 'main.py', 'false'], ['xml', 'scene.xml', 'false']]);
  items('file-list')[2].click();
  expect(handlers.onFile).toHaveBeenCalledWith(FILES[2]);
  explorer.setActiveFile('main.py');
  expect(items('file-list').map((li) => li.getAttribute('aria-current'))).toEqual(['false', 'true', 'false']);
});

it('hides and shows itself through its two buttons', () => {
  document.getElementById('explorer-toggle')!.click();
  expect(handlers.onHide).toHaveBeenCalled();
  document.getElementById('explorer-reopen')!.click();
  expect(handlers.onShow).toHaveBeenCalled();
});

it('has one Open button whose menu offers a .zip file or a folder, with icons and tooltips', () => {
  const open = document.getElementById('open-button')!;
  expect(open.textContent).toBe('Open');
  expect(open.title).toBe('Open an exercise from a .zip file or a folder');
  expect(open.querySelector('svg')).not.toBeNull();
  expect(document.getElementById('explorer-toggle')!.getAttribute('aria-label')).toBe('Hide the Explorer');
  expect(document.getElementById('explorer-toggle')!.querySelector('svg')).not.toBeNull();
});

it('closes the Open menu after a pick and on a click elsewhere', () => {
  const menu = document.getElementById('open-menu') as HTMLDetailsElement;
  menu.open = true;
  document.getElementById('open-zip')!.dispatchEvent(new Event('change'));
  expect(menu.open).toBe(false);
  menu.open = true;
  document.getElementById('open-menu')!.querySelector('label')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(menu.open).toBe(true);
  document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(menu.open).toBe(false);
});

const THEMED = [
  { id: 'lerobot-so101/01-hello-arm', title: 'Hello SO-101', theme: 'LeRobot SO-101' },
  { id: 'hola-the-explorer/1a-x', title: 'Hola 1A', theme: 'Hola the Explorer' },
  { id: 'hola-the-explorer/1b-y', title: 'Hola 1B', theme: 'Hola the Explorer' },
  { id: 'khoj-o-drone/1b-z', title: 'Khojo 1B', theme: 'Khoj-o-Drone' },
  { id: 'pacbot/2a-w', title: 'PacBot 2A', theme: 'PacBot' },
];
const groups = () => [...document.querySelectorAll<HTMLDetailsElement>('#exercise-list details.theme')];
const memory = () => {
  const map = new Map<string, string>();
  return { map, get: () => ({ getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } }) as unknown as Storage };
};

it('groups exercises by their theme folder, in index order, with a count', () => {
  explorer.setExercises(THEMED, 'lerobot-so101/01-hello-arm', null);
  expect(groups().map((g) => [g.dataset.theme, g.querySelector('summary')!.textContent])).toEqual([
    ['lerobot-so101', 'LeRobot SO-1011'], ['hola-the-explorer', 'Hola the Explorer2'], ['khoj-o-drone', 'Khoj-o-Drone1'], ['pacbot', 'PacBot1'],
  ]);
  expect([...groups()[1].querySelectorAll('li')].map((li) => li.dataset.id)).toEqual(['hola-the-explorer/1a-x', 'hola-the-explorer/1b-y']);
});

it('puts exercises outside a theme folder under Exercises', () => {
  explorer.setExercises(ENTRIES, '01-hello-arm', null);
  expect(groups().map((g) => g.querySelector('summary')!.firstChild!.textContent)).toEqual(['Exercises']);
});

it('opens the group holding the current exercise and keeps the others closed', () => {
  explorer.setExercises(THEMED, 'hola-the-explorer/1b-y', null);
  expect(groups().map((g) => g.open)).toEqual([false, true, false, false]);
});

it('remembers which groups were opened or closed', () => {
  const store = memory();
  const first = new Explorer(document.getElementById('explorer')!, handlers, store.get);
  first.setExercises(THEMED, 'lerobot-so101/01-hello-arm', null);
  groups()[3].open = true;
  groups()[3].dispatchEvent(new Event('toggle'));
  groups()[1].open = true;
  groups()[1].dispatchEvent(new Event('toggle'));
  groups()[1].open = false;
  groups()[1].dispatchEvent(new Event('toggle'));
  const again = new Explorer(document.getElementById('explorer')!, handlers, store.get);
  again.setExercises(THEMED, 'lerobot-so101/01-hello-arm', null); // the current exercise's group opens on every visit
  expect(groups().map((g) => g.open)).toEqual([true, false, false, true]);
});

it('opening an exercise in a closed group opens that group', () => {
  explorer.setExercises(THEMED, 'lerobot-so101/01-hello-arm', null);
  explorer.setExercises(THEMED, 'khoj-o-drone/1b-z', null);
  expect(groups()[2].open).toBe(true);
});

it('still groups when browser storage is blocked', () => {
  const blocked = new Explorer(document.getElementById('explorer')!, handlers, () => { throw new Error('blocked'); });
  blocked.setExercises(THEMED, 'pacbot/2a-w', null);
  groups()[0].open = true;
  groups()[0].dispatchEvent(new Event('toggle'));
  expect(groups().map((g) => g.open)).toEqual([true, false, false, true]);
});
