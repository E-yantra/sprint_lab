// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { CodeStore } from '../../../src/ui/code-store';
import { downloadText } from '../../../src/ui/download';
import { memoryStorage } from '../../helpers';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('saves, loads and clears code per exercise and file', () => {
  const s = memoryStorage();
  const store = new CodeStore(() => s);
  expect(store.load('03-first-node', 'main.py')).toBeNull();
  store.save('03-first-node', 'main.py', 'x = 1\n');
  store.save('dropped:my zip', 'main.py', 'y = 2\n');
  expect(s.map.get('simlab.code.03-first-node:main.py')).toBe('x = 1\n');
  expect(store.load('03-first-node', 'main.py')).toBe('x = 1\n');
  expect(store.load('dropped:my zip', 'main.py')).toBe('y = 2\n');
  store.clear('03-first-node', 'main.py');
  expect(store.load('03-first-node', 'main.py')).toBeNull();
});

it('quietly does nothing when storage is blocked or full', () => {
  const blocked = new CodeStore(() => { throw new Error('SecurityError'); });
  expect(blocked.load('a', 'main.py')).toBeNull();
  expect(() => blocked.save('a', 'main.py', 'x')).not.toThrow();
  const full = memoryStorage();
  full.setItem = () => { throw new Error('QuotaExceededError'); };
  expect(() => new CodeStore(() => full).save('a', 'main.py', 'x')).not.toThrow();
  expect(new CodeStore(() => null).load('a', 'main.py')).toBeNull();
});

it('downloads text as a named file', () => {
  vi.useFakeTimers();
  const created: Blob[] = [];
  URL.createObjectURL = vi.fn((b: Blob) => { created.push(b); return 'blob:file'; });
  URL.revokeObjectURL = vi.fn();
  let clicked: { download: string; href: string } | null = null;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked = { download: this.download, href: this.href };
  });
  downloadText(document, 'main.py', 'print(1)\n');
  expect(clicked).toEqual({ download: 'main.py', href: 'blob:file' });
  expect(created[0].type).toBe('text/x-python');
  expect(document.querySelector('a')).toBeNull();
  vi.advanceTimersByTime(1000);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:file');
});
