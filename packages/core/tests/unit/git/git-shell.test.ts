import * as git from 'isomorphic-git';
import { describe, expect, it } from 'vitest';
import { FolderFs } from '../../../src/git/folder-fs';
import { GitShell, isCommitted, words } from '../../../src/git/git-shell';
import { lineDiff } from '../../../src/git/diff';
import { MemDir } from './memory-dir';

function shell(root: MemDir, changed: Array<string[] | 'all'> = []) {
  const id: { name?: string; email?: string } = {};
  const sh = new GitShell({
    folder: () => root, relay: () => 'http://relay.invalid', token: { get: () => null, set: () => undefined },
    identity: { get: () => id, set: (k, v) => { id[k] = v; } },
    onFilesChanged: async (p) => { changed.push(p); }, afterClone: async () => 0,
  });
  const lines: string[] = [];
  const run = async (line: string) => {
    lines.length = 0;
    const code = await sh.run(line, { out: (l) => lines.push(l), err: (l) => lines.push(`ERR ${l}`) }, new AbortController().signal);
    return { code, text: lines.join('\n') };
  };
  return run;
}

async function repoWithFile(text: string) {
  const root = new MemDir('team');
  const fs = new FolderFs(root);
  await git.init({ fs: fs.client, dir: '/', defaultBranch: 'main' });
  await fs.mkdir('/e-yugma');
  await fs.mkdir('/e-yugma/task1');
  await fs.mkdir('/e-yugma/task1/1a-figure-eight');
  await fs.writeFile('/e-yugma/task1/1a-figure-eight/main.ino', text);
  return { root, fs };
}

const FILE = 'e-yugma/task1/1a-figure-eight/main.ino';

describe('GIT tab', () => {
  it('splits words with quotes', () => {
    expect(words('git commit -m "two words" -m \'x y\'')).toEqual(['git', 'commit', '-m', 'two words', '-m', 'x y']);
  });

  it('diffs lines', () => {
    expect(lineDiff('a\nb\nc\n', 'a\nB\nc\n')).toEqual(['--- a', '+++ b', '@@ -1,3 +1,3 @@', ' a', '-b', '+B', ' c']);
    expect(lineDiff('same', 'same')).toEqual([]);
  });

  it('adds, commits, shows status/log/diff, restores and knows committed versions', async () => {
    const { root, fs } = await repoWithFile('void setup(){}\n');
    const changed: Array<string[] | 'all'> = [];
    const run = shell(root, changed);
    expect((await run('git status')).text).toMatch(/Untracked files[\s\S]*main\.ino/);
    expect((await run('git commit -m "first"')).text).toMatch(/Please tell Git who you are/);
    await run('git config user.name "Ana"');
    await run('git config user.email "ana@example.com"');
    await run('git add -A');
    expect((await run('git status')).text).toMatch(/Changes to be committed:[\s\S]*new file: +e-yugma/);
    expect((await run('git commit -m "first"')).text).toMatch(/\[main [0-9a-f]{7}\] first/);
    expect((await run('git status')).text).toMatch(/working tree clean/);
    await fs.writeFile(`/${FILE}`, 'void setup(){ int x; }\n');
    expect((await run('git status')).text).toMatch(/Changes not staged[\s\S]*modified: +e-yugma/);
    expect((await run('git diff')).text).toMatch(/ERR -void setup\(\)\{\}\n\+void setup\(\)\{ int x; \}/);
    expect(await isCommitted(root, FILE, 'void setup(){ int x; }\n')).toBe('no');
    expect((await run('git commit -am "submission_task1a v2"')).text).toMatch(/submission commit/);
    expect(await isCommitted(root, FILE, 'void setup(){ int x; }\n')).toBe('yes');
    expect(await isCommitted(root, FILE, 'void setup(){}\n')).toBe('yes');
    expect((await run('git log --oneline')).text.split('\n')).toHaveLength(2);
    expect((await run(`git restore --source HEAD~1 ${FILE}`)).code).toBe(0);
    expect(await fs.readFile(`/${FILE}`, 'utf8')).toBe('void setup(){}\n');
    expect(changed).toContainEqual([FILE]);
    expect((await run('git push')).text).toMatch(/not logged in/);
    expect((await run('ls')).code).toBe(127);
  });

  it('a folder that is not a repository says so', async () => {
    const run = shell(new MemDir('empty'));
    expect((await run('git status')).text).toMatch(/not a Git repository/);
    expect(await isCommitted(new MemDir('x'), FILE, '')).toBe('not-a-repo');
  });
});
