import { describe, expect, it } from 'vitest';
import { CodeStore } from '../../../src/ui/code-store';
import { splitCodePath, unzipCode, zipCode } from '../../../src/ui/my-code';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

describe('MY CODE (saving like eY-Web-Lab)', () => {
  it('CodeStore lists every saved file and reports saves', () => {
    const storage = memoryStorage();
    const store = new CodeStore(() => storage);
    const seen: string[] = [];
    store.onSave((s, ok) => seen.push(`${s.exercise}:${s.file}:${ok}`));
    store.save('spark/01-motors', 'main.c', 'int x;');
    store.save('lerobot-so101/05-the-chatterbox', 'main.py', 'print(1)');
    storage.setItem('unrelated', 'x');
    expect(store.entries()).toEqual([
      { exercise: 'lerobot-so101/05-the-chatterbox', file: 'main.py', text: 'print(1)' },
      { exercise: 'spark/01-motors', file: 'main.c', text: 'int x;' },
    ]);
    expect(seen).toEqual(['spark/01-motors:main.c:true', 'lerobot-so101/05-the-chatterbox:main.py:true']);
  });

  it('a refused save is reported, not thrown', () => {
    const storage = memoryStorage();
    storage.setItem = () => { throw new Error('QuotaExceededError'); };
    const store = new CodeStore(() => storage);
    const seen: boolean[] = [];
    store.onSave((_s, ok) => seen.push(ok));
    store.save('a/b', 'main.c', 'x');
    expect(seen).toEqual([false]);
  });

  it('Download and Upload round-trip, leaving out dropped scenes', () => {
    const zip = zipCode([
      { exercise: 'spark/01-motors', file: 'main.c', text: 'int main(void){}' },
      { exercise: 'dropped:mine', file: 'main.py', text: 'x' },
    ]);
    expect(unzipCode(zip)).toEqual([{ exercise: 'spark/01-motors', file: 'main.c', text: 'int main(void){}' }]);
  });

  it('only takes code files of valid exercise folders from a .zip', () => {
    expect(splitCodePath('e-yugma/spark/01-motors/main.c')).toEqual({ exercise: 'spark/01-motors', file: 'main.c' });
    expect(splitCodePath('spark/../../etc/main.c')).toBeNull();
    expect(splitCodePath('/abs/x/main.c')).toBeNull();
    expect(splitCodePath('spark/01-motors/run.sh')).toBeNull();
    expect(splitCodePath('main.c')).toBeNull();
  });
});
