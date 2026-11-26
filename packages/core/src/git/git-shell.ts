/**
 * The GIT tab's commands: real Git (isomorphic-git) on the linked folder, so students need no
 * Git installation, on any OS. Clone, pull and push go through e-Yantra's relay (browsers may
 * not talk to github.com's Git servers directly), signed in with the student's personal access
 * token (`git login`; kept only in this browser).
 *
 * Commands: help, login, logout, clone, status, add, commit, log, diff, restore, checkout,
 * switch, branch, pull, push, remote -v, config. Paths are relative to the linked folder.
 */
import { Buffer } from 'buffer';
import * as git from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import type { Completion } from '../ros/cli/complete';
import type { TerminalIO } from '../ui/terminal';
import { FolderFs, type DirLike } from './folder-fs';
import { lineDiff } from './diff';

const G = globalThis as { Buffer?: unknown };
G.Buffer ??= Buffer;

const DIR = '/';
const ROOT_CODE = 'e-yugma';
/** Files an OS drops into folders: a folder holding only these counts as empty. */
const OS_FILES = new Set(['.DS_Store', 'desktop.ini', 'Thumbs.db', ROOT_CODE]);

export interface GitShellHost {
  /** The linked folder, or null (MY CODE → Link a folder). */
  folder(): DirLike | null;
  /** Base URL of the relay to github.com (isomorphic-git's corsProxy). */
  relay(): string;
  token: { get(): string | null; set(token: string | null): void };
  /** Author name/e-mail kept in this browser (git config before a clone). */
  identity: { get(): { name?: string; email?: string }; set(key: 'name' | 'email', value: string): void };
  /** Git changed these files in the folder (restore, pull, checkout): show them if they are open. */
  onFilesChanged(paths: string[] | 'all'): Promise<void>;
  /** After a clone: put the code saved in this browser back into the folder (nothing is lost). */
  afterClone(): Promise<number>;
}

export const GIT_COMMANDS = ['help', 'login', 'logout', 'clone', 'status', 'add', 'commit', 'log', 'diff', 'restore', 'checkout', 'switch', 'branch', 'pull', 'push', 'remote', 'config'];

const HELP = [
  'Git in the portal, on your linked folder:',
  '  git login                      save your GitHub token in this browser (git logout removes it)',
  '  git clone <url>                copy your team repository into the linked folder',
  '  git config user.name "Name"    and  git config user.email "you@example.com"',
  '  git status                     what changed since the last commit',
  '  git add -A    |  git add <file>   choose what goes into the next commit',
  '  git commit -m "message"        save a version  (git commit -am "message": add + commit)',
  '  git log --oneline              the versions so far',
  '  git diff [<file>]              the changes since the last commit, line by line',
  '  git restore <file>             throw away changes: back to the last commit',
  '  git restore --source <commit> <file>   bring back an older version of a file',
  '  git pull  /  git push          get your team\'s commits  /  send yours to GitHub',
  '  git branch  |  git switch <branch>  |  git remote -v',
];

class Fail extends Error {}

/** Split a command line into words; "double" and 'single' quotes group words. */
export function words(line: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] ?? m[3]);
  return out;
}

export class GitShell {
  constructor(private readonly host: GitShellHost) {}

  complete(line: string): Completion {
    const w = line.trimStart().split(/\s+/);
    if (w.length === 1 && 'git'.startsWith(w[0]) && w[0] !== 'git') return { line: 'git ', options: [] };
    if (w[0] === 'git' && w.length === 2) {
      const options = GIT_COMMANDS.filter((c) => c.startsWith(w[1]));
      if (options.length === 1) return { line: `git ${options[0]} `, options: [] };
      return { line, options };
    }
    return { line, options: [] };
  }

  async run(line: string, io: TerminalIO, signal: AbortSignal): Promise<number> {
    const args = words(line);
    if (args[0] !== 'git') {
      io.err(`${args[0]}: only git commands run here (type git help).`);
      return 127;
    }
    const [cmd = 'help', ...rest] = args.slice(1);
    try {
      switch (cmd) {
        case 'help': case '--help': case '-h': HELP.forEach((l) => io.out(l)); return 0;
        case 'login': return await this.login(io);
        case 'logout': this.host.token.set(null); io.out('Logged out: the token is removed from this browser.'); return 0;
        case 'clone': return await this.clone(rest, io, signal);
        case 'status': return await this.status(io);
        case 'add': return await this.add(rest, io);
        case 'commit': return await this.commit(rest, io);
        case 'log': return await this.log(rest, io);
        case 'diff': return await this.diff(rest, io);
        case 'restore': return await this.restore(rest, io);
        case 'checkout': return await this.checkout(rest, io);
        case 'switch': return await this.switchBranch(rest, io);
        case 'branch': return await this.branch(rest, io);
        case 'pull': return await this.pull(io, signal);
        case 'push': return await this.push(io, signal);
        case 'remote': return await this.remote(io);
        case 'config': return await this.config(rest, io);
        default:
          io.err(`git: '${cmd}' is not available here. Type git help for the commands you can use.`);
          return 1;
      }
    } catch (err) {
      io.err(this.explain(err));
      return 1;
    }
  }

  // ------------------------------------------------------------------ helpers

  private fsFor(): FolderFs {
    const folder = this.host.folder();
    if (!folder) throw new Fail('No folder is linked. In MY CODE (left), click Link a folder first.');
    return new FolderFs(folder);
  }

  /** The linked folder, which must be a Git repository. */
  private async repo(): Promise<{ fs: { promises: FolderFs }; dir: string }> {
    const fs = this.fsFor();
    try {
      await fs.stat('/.git/HEAD');
    } catch {
      throw new Fail('fatal: the linked folder is not a Git repository. Clone your team repository into it first: git clone https://github.com/eYantra-classroom/es2_<team_id>');
    }
    return { fs: fs.client, dir: DIR };
  }

  private auth() {
    return {
      onAuth: () => {
        const token = this.host.token.get();
        if (!token) return { cancel: true };
        return { username: 'x-access-token', password: token };
      },
      onAuthFailure: () => ({ cancel: true }),
    };
  }

  private needToken(): void {
    if (!this.host.token.get()) throw new Fail('You are not logged in to GitHub here. Run git login and paste your personal access token.');
  }

  private async author(r: { fs: { promises: FolderFs }; dir: string }): Promise<{ name: string; email: string }> {
    const saved = this.host.identity.get();
    const name = (await git.getConfig({ ...r, path: 'user.name' }) as string | undefined) ?? saved.name;
    const email = (await git.getConfig({ ...r, path: 'user.email' }) as string | undefined) ?? saved.email;
    if (!name || !email) {
      throw new Fail('Please tell Git who you are first:\n  git config user.name "Your Name"\n  git config user.email "you@example.com"');
    }
    return { name, email };
  }

  private async branchName(r: { fs: { promises: FolderFs }; dir: string }): Promise<string> {
    const b = await git.currentBranch({ ...r });
    if (!b) throw new Fail('You are not on a branch. Go back with: git switch main');
    return b;
  }

  /** A commit from what students type: a full or short id, a branch, HEAD, HEAD~2, origin/main. */
  private async resolve(r: { fs: { promises: FolderFs }; dir: string }, rev: string): Promise<string> {
    const m = /^(.*?)~(\d*)$/.exec(rev);
    const base = m ? m[1] || 'HEAD' : rev;
    const back = m ? Number(m[2] || '1') : 0;
    let oid: string;
    try {
      oid = await git.resolveRef({ ...r, ref: base });
    } catch {
      if (!/^[0-9a-f]{4,40}$/i.test(base)) throw new Fail(`fatal: '${rev}' is not a commit, branch or tag here (see git log --oneline).`);
      try {
        oid = await git.expandOid({ ...r, oid: base.toLowerCase() });
      } catch {
        throw new Fail(`fatal: no commit starts with '${base}' (see git log --oneline).`);
      }
    }
    if (back > 0) {
      const commits = await git.log({ ...r, ref: oid, depth: back + 1 });
      if (commits.length <= back) throw new Fail(`fatal: '${rev}': there are not that many commits before it.`);
      oid = commits[back].oid;
    }
    return oid;
  }

  private async rows(r: { fs: { promises: FolderFs }; dir: string }) {
    return (await git.statusMatrix({ ...r })).map(([file, head, work, stage]) => ({ file, head, work, stage }));
  }

  private explain(err: unknown): string {
    if (err instanceof Fail) return err.message;
    const e = err as { code?: string; message?: string; data?: { statusCode?: number; filepaths?: string[] } };
    switch (e.code) {
      case 'HttpError':
        if (e.data?.statusCode === 401 || e.data?.statusCode === 403) {
          return 'GitHub refused your token. Check it has access to your team repository with Contents: Read and write (and is not expired), then git login again.';
        }
        if (e.data?.statusCode === 404) return 'Repository not found, or your token cannot see it. Check the URL (git remote -v) and that your token was made for eYantra-classroom with this repository selected.';
        return `GitHub could not be reached (${e.data?.statusCode ?? 'network'}). Try again in a minute.`;
      case 'UserCanceledError':
        return this.host.token.get() ? 'GitHub refused your token (git login to paste a new one).' : 'You are not logged in to GitHub here. Run git login first.';
      case 'CheckoutConflictError':
        return `error: your uncommitted changes would be overwritten:\n  ${(e.data?.filepaths ?? []).join('\n  ')}\nCommit them first (git commit -am "message"), or throw them away (git restore <file>).`;
      case 'PushRejectedError':
        return 'Push rejected: GitHub has commits you do not have yet (a teammate pushed). Run git pull, then git push again.';
      case 'NotFoundError':
        return `fatal: ${e.message ?? 'not found'}`;
      default:
        if (err instanceof TypeError && /fetch/i.test(err.message)) return 'Could not reach the Git relay. Check your internet connection, then try again.';
        return `error: ${e.message ?? String(err)}`;
    }
  }

  // ------------------------------------------------------------------ commands

  private async login(io: TerminalIO): Promise<number> {
    if (!io.ask) throw new Fail('This terminal cannot ask for a token.');
    io.out('No token yet? On GitHub: Settings > Developer settings > Personal access tokens > Fine-grained tokens (Start here, section 4).');
    const token = (await io.ask('Paste your GitHub personal access token (it is not shown): ', true))?.trim();
    if (!token) {
      io.err('No token: nothing changed.');
      return 1;
    }
    if (!/^(github_pat_|gh[pousr]_)[A-Za-z0-9_]{20,}$/.test(token)) {
      io.err('That does not look like a GitHub token (they start with github_pat_). See the Start here page, section 4.');
      return 1;
    }
    let who = '';
    try {
      const res = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
      if (res.status === 401) {
        io.err('GitHub says this token is not valid (expired or mistyped). Nothing saved.');
        return 1;
      }
      if (res.ok) who = ((await res.json()) as { login?: string }).login ?? '';
    } catch {
      // Offline: keep it; clone/push will say if it is wrong.
    }
    this.host.token.set(token);
    io.out(who ? `Logged in as ${who}. The token is kept only in this browser (git logout removes it).` : 'Token saved in this browser (git logout removes it).');
    return 0;
  }

  private async clone(rest: string[], io: TerminalIO, signal: AbortSignal): Promise<number> {
    const url = rest.find((a) => !a.startsWith('-'));
    if (!url) throw new Fail('usage: git clone https://github.com/eYantra-classroom/es2_<team_id>');
    if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+?(\.git)?\/?$/.test(url)) throw new Fail('fatal: clone a https://github.com/... repository URL (copy it from your repository page on GitHub).');
    this.needToken();
    const fs = this.fsFor();
    const names = await fs.readdir('/');
    if (names.includes('.git')) throw new Fail('fatal: the linked folder is already a Git repository (git status shows it). To clone again, link a new empty folder.');
    const other = names.filter((n) => !OS_FILES.has(n));
    if (other.length) throw new Fail(`fatal: the linked folder is not empty (${other.slice(0, 4).join(', ')}${other.length > 4 ? ', …' : ''}). Link a new, empty folder, then clone.`);
    io.out(`Cloning into '${this.host.folder()!.name}'...`);
    let phase = '';
    const clean = url.replace(/\/$/, '');
    await git.clone({
      fs: fs.client, http, dir: DIR, url: clean, corsProxy: this.host.relay(), singleBranch: true, noCheckout: true, ...this.auth(),
      onProgress: (p) => {
        if (signal.aborted) throw new Fail('Stopped.');
        if (p.phase !== phase) {
          phase = p.phase;
          io.out(`  ${p.phase}…`);
        }
      },
    });
    const r = { fs: fs.client, dir: DIR };
    const branch = (await git.currentBranch({ ...r })) ?? 'main';
    try {
      await git.checkout({ ...r, ref: branch, force: true });
    } catch (err) {
      if ((err as { code?: string }).code !== 'NotFoundError') throw err; // an empty repository: nothing to check out
      io.out('warning: you appear to have cloned an empty repository.');
    }
    const kept = await this.host.afterClone();
    io.out('Done. Your folder is now a copy of the repository.');
    if (kept > 0) {
      io.out(`The code saved in this browser (${kept} file${kept === 1 ? '' : 's'}) was kept: git status shows where it differs from the repository.`);
      io.out('To use the repository\'s version of a file instead: git restore <file>');
    }
    return 0;
  }

  private async status(io: TerminalIO): Promise<number> {
    const r = await this.repo();
    const branch = await git.currentBranch({ ...r });
    io.out(branch ? `On branch ${branch}` : 'HEAD detached (git switch main to go back)');
    if (branch) {
      const ahead = await this.ahead(r, branch);
      if (ahead !== null) {
        io.out(ahead === 0 ? `Your branch is up to date with 'origin/${branch}'.` : `Your branch is ahead of 'origin/${branch}' by ${ahead} commit${ahead === 1 ? '' : 's'}. (use "git push" to send them)`);
      }
    }
    if (await this.mergeHead(r)) io.out('You are finishing a merge: fix the files with conflicts, git add them, then git commit -m "merge".');
    const rows = await this.rows(r);
    const staged: string[] = [];
    const unstaged: string[] = [];
    const untracked: string[] = [];
    for (const { file, head, work, stage } of rows) {
      if (head === 0 && stage !== 0) staged.push(`new file:   ${file}`);
      else if (head === 1 && stage === 0) staged.push(`deleted:    ${file}`);
      else if (head === 1 && (stage === 2 || stage === 3)) staged.push(`modified:   ${file}`);
      if (work === 2 && (stage === 1 || stage === 3)) unstaged.push(`modified:   ${file}`);
      else if (work === 0 && stage !== 0) unstaged.push(`deleted:    ${file}`);
      if (head === 0 && stage === 0 && work === 2) untracked.push(file);
    }
    if (staged.length) {
      io.out('');
      io.out('Changes to be committed:');
      staged.forEach((s) => io.out(`        ${s}`));
    }
    if (unstaged.length) {
      io.out('');
      io.out('Changes not staged for commit:  (git add <file>, or git commit -am "message")');
      unstaged.forEach((s) => io.out(`        ${s}`));
    }
    if (untracked.length) {
      io.out('');
      io.out('Untracked files:  (git add <file> to include them)');
      untracked.forEach((s) => io.out(`        ${s}`));
    }
    if (!staged.length && !unstaged.length && !untracked.length) io.out('nothing to commit, working tree clean');
    return 0;
  }

  /** Commits on the branch that origin/<branch> does not have, or null without a remote branch. */
  private async ahead(r: { fs: { promises: FolderFs }; dir: string }, branch: string): Promise<number | null> {
    let remote: string;
    try {
      remote = await git.resolveRef({ ...r, ref: `refs/remotes/origin/${branch}` });
    } catch {
      return null;
    }
    const commits = await git.log({ ...r, ref: branch, depth: 200 }).catch(() => []);
    const i = commits.findIndex((c) => c.oid === remote);
    return i < 0 ? null : i;
  }

  private async add(rest: string[], io: TerminalIO): Promise<number> {
    const r = await this.repo();
    if (rest.length === 0) throw new Fail('Nothing specified, nothing added. Use git add -A (everything) or git add <file>.');
    const all = rest.some((a) => a === '-A' || a === '--all' || a === '.');
    const wanted = rest.filter((a) => !a.startsWith('-') && a !== '.').map((p) => p.replace(/^\.\//, '').replace(/\/$/, ''));
    const rows = await this.rows(r);
    const matches = (file: string) => all || wanted.some((w) => file === w || file.startsWith(`${w}/`));
    for (const w of wanted) {
      if (!all && !rows.some((row) => row.file === w || row.file.startsWith(`${w}/`))) throw new Fail(`fatal: pathspec '${w}' did not match any files`);
    }
    for (const row of rows) {
      if (!matches(row.file)) continue;
      if (row.work === 0 && (row.head === 1 || row.stage !== 0)) await git.remove({ ...r, filepath: row.file });
      else if (row.work === 2 && row.stage !== 2) await git.add({ ...r, filepath: row.file });
    }
    void io;
    return 0;
  }

  private async mergeHead(r: { fs: { promises: FolderFs }; dir: string }): Promise<string | null> {
    try {
      return ((await r.fs.promises.readFile('/.git/MERGE_HEAD', 'utf8')) as string).trim() || null;
    } catch {
      return null;
    }
  }

  private async commit(rest: string[], io: TerminalIO): Promise<number> {
    const r = await this.repo();
    const messages: string[] = [];
    let all = false;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '-m' || a === '--message' || a === '-am' || a === '-a' && rest[i + 1] === '-m') {
        if (a === '-am') all = true;
        if (a === '-a') {
          all = true;
          i += 1;
        }
        const msg = rest[i + 1];
        if (msg === undefined) throw new Fail('error: switch `m\' requires a value: git commit -m "what you changed"');
        messages.push(msg);
        i += 1;
      } else if (a.startsWith('--message=')) messages.push(a.slice(10));
      else if (a === '-a' || a === '--all') all = true;
      else throw new Fail(`error: '${a}' is not supported here. Use git commit -m "message" or git commit -am "message".`);
    }
    if (messages.length === 0 || !messages.join('').trim()) throw new Fail('Write a message: git commit -m "what you changed"');
    const author = await this.author(r);
    if (all) {
      for (const row of await this.rows(r)) {
        if (row.head !== 1 && row.stage === 0) continue; // untracked: -a leaves them out, as in Git
        if (row.work === 0 && row.stage !== 0) await git.remove({ ...r, filepath: row.file });
        else if (row.work === 2 && row.stage !== 2) await git.add({ ...r, filepath: row.file });
      }
    }
    const merge = await this.mergeHead(r);
    const rows = await this.rows(r);
    const stagedCount = rows.filter((x) => (x.head === 0 && x.stage !== 0) || (x.head === 1 && x.stage !== 1)).length;
    if (stagedCount === 0 && !merge) {
      io.out('nothing to commit (git status shows what changed; git add <file> or git commit -am "message")');
      return 1;
    }
    let parent: string[] | undefined;
    if (merge) parent = [await git.resolveRef({ ...r, ref: 'HEAD' }), merge];
    const message = messages.join('\n\n');
    const oid = await git.commit({ ...r, message, author, ...(parent ? { parent } : {}) });
    if (merge) await r.fs.promises.unlink('/.git/MERGE_HEAD').catch(() => undefined);
    const branch = (await git.currentBranch({ ...r })) ?? 'HEAD';
    io.out(`[${branch} ${oid.slice(0, 7)}] ${message.split('\n')[0]}`);
    io.out(` ${stagedCount} file${stagedCount === 1 ? '' : 's'} changed`);
    if (/^submission_task(1a|1b|2a|2b)\b/i.test(message)) io.out('This is a submission commit: git push sends it for grading.');
    return 0;
  }

  private async log(rest: string[], io: TerminalIO): Promise<number> {
    const r = await this.repo();
    const oneline = rest.includes('--oneline');
    let depth = 50;
    for (let i = 0; i < rest.length; i++) {
      const n = /^-(\d+)$/.exec(rest[i]) ?? (rest[i] === '-n' ? [rest[i], rest[i + 1]] : null);
      if (n) depth = Math.max(1, Number(n[1]) || depth);
    }
    let commits;
    try {
      commits = await git.log({ ...r, ref: 'HEAD', depth });
    } catch {
      io.out('No commits yet.');
      return 0;
    }
    for (const c of commits) {
      const { message, author } = c.commit;
      if (oneline) {
        io.out(`${c.oid.slice(0, 7)} ${message.split('\n')[0]}`);
        continue;
      }
      io.out(`commit ${c.oid}`);
      io.out(`Author: ${author.name} <${author.email}>`);
      io.out(`Date:   ${new Date(author.timestamp * 1000).toString()}`);
      io.out('');
      message.trimEnd().split('\n').forEach((l) => io.out(`    ${l}`));
      io.out('');
    }
    return 0;
  }

  /** Changes in the folder since the last commit (like git diff HEAD). */
  private async diff(rest: string[], io: TerminalIO): Promise<number> {
    const r = await this.repo();
    const wanted = rest.filter((a) => !a.startsWith('-')).map((p) => p.replace(/^\.\//, ''));
    const head = await git.resolveRef({ ...r, ref: 'HEAD' }).catch(() => null);
    let any = false;
    for (const row of await this.rows(r)) {
      if (wanted.length && !wanted.some((w) => row.file === w || row.file.startsWith(`${w}/`))) continue;
      if (row.head === 1 && row.work === 1) continue;
      if (row.head === 0 && row.stage === 0) continue; // untracked
      const before = row.head === 1 && head ? new TextDecoder().decode((await git.readBlob({ ...r, oid: head, filepath: row.file })).blob) : '';
      const after = row.work === 0 ? '' : (await r.fs.promises.readFile(`/${row.file}`, 'utf8')) as string;
      any = true;
      io.out(`diff --git a/${row.file} b/${row.file}`);
      for (const l of lineDiff(before, after)) (l.startsWith('-') && !l.startsWith('---') ? io.err : io.out)(l);
    }
    if (!any) io.out('No changes since the last commit.');
    return 0;
  }

  /** Write the file as it is in `oid` (a commit) to the folder. */
  private async writeFrom(r: { fs: { promises: FolderFs }; dir: string }, oid: string, filepath: string): Promise<void> {
    let blob: Uint8Array;
    try {
      ({ blob } = await git.readBlob({ ...r, oid, filepath }));
    } catch {
      throw new Fail(`error: '${filepath}' is not in commit ${oid.slice(0, 7)}.`);
    }
    await r.fs.promises.writeFile(`/${filepath}`, blob);
  }

  private async restore(rest: string[], io: TerminalIO): Promise<number> {
    const r = await this.repo();
    let source = 'HEAD';
    let staged = false;
    const files: string[] = [];
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--source' || a === '-s') source = rest[(i += 1)] ?? '';
      else if (a.startsWith('--source=')) source = a.slice(9);
      else if (a === '--staged' || a === '-S') staged = true;
      else if (a === '--worktree' || a === '-W' || a === '--') continue;
      else files.push(a.replace(/^\.\//, ''));
    }
    if (!files.length || !source) throw new Fail('usage: git restore <file>   or   git restore --source <commit> <file>');
    if (staged) {
      for (const f of files) await git.resetIndex({ ...r, filepath: f });
      return 0;
    }
    const oid = await this.resolve(r, source);
    for (const f of files) {
      await this.writeFrom(r, oid, f);
      if (source !== 'HEAD') io.out(`Restored ${f} from ${oid.slice(0, 7)}. Commit it to keep this version: git commit -am "back to ${oid.slice(0, 7)}"`);
    }
    await this.host.onFilesChanged(files);
    return 0;
  }

  private async checkout(rest: string[], io: TerminalIO): Promise<number> {
    const dash = rest.indexOf('--');
    if (dash >= 0) {
      const rev = dash > 0 ? rest[0] : 'HEAD';
      return this.restore(['--source', rev, ...rest.slice(dash + 1)], io);
    }
    if (rest[0] === '-b') return this.switchBranch(['-c', ...rest.slice(1)], io);
    return this.switchBranch(rest, io);
  }

  private async switchBranch(rest: string[], io: TerminalIO): Promise<number> {
    const r = await this.repo();
    const create = rest[0] === '-c' || rest[0] === '--create';
    const name = create ? rest[1] : rest[0];
    if (!name) throw new Fail('usage: git switch <branch>   (git switch -c <new-branch> to make one)');
    if (create) {
      await git.branch({ ...r, ref: name, checkout: true });
      io.out(`Switched to a new branch '${name}'`);
      return 0;
    }
    const local = await git.listBranches({ ...r });
    if (!local.includes(name)) {
      const remote = await git.listBranches({ ...r, remote: 'origin' });
      if (!remote.includes(name)) throw new Fail(`fatal: invalid reference: ${name} (git branch lists the branches)`);
    }
    await git.checkout({ ...r, ref: name });
    io.out(`Switched to branch '${name}'`);
    await this.host.onFilesChanged('all');
    return 0;
  }

  private async branch(rest: string[], io: TerminalIO): Promise<number> {
    const r = await this.repo();
    if (rest.length && !rest[0].startsWith('-')) {
      await git.branch({ ...r, ref: rest[0] });
      return 0;
    }
    const current = await git.currentBranch({ ...r });
    for (const b of await git.listBranches({ ...r })) io.out(`${b === current ? '*' : ' '} ${b}`);
    if (rest.includes('-a') || rest.includes('-r')) {
      for (const b of await git.listBranches({ ...r, remote: 'origin' })) if (b !== 'HEAD') io.out(`  remotes/origin/${b}`);
    }
    return 0;
  }

  private async remote(io: TerminalIO): Promise<number> {
    const r = await this.repo();
    for (const { remote, url } of await git.listRemotes({ ...r })) {
      io.out(`${remote}\t${url} (fetch)`);
      io.out(`${remote}\t${url} (push)`);
    }
    return 0;
  }

  private async config(rest: string[], io: TerminalIO): Promise<number> {
    const args = rest.filter((a) => a !== '--global' && a !== '--local');
    const [key, value] = args;
    if (key !== 'user.name' && key !== 'user.email') throw new Fail('Only git config user.name "Your Name" and git config user.email "you@example.com" are used here.');
    const field = key === 'user.name' ? 'name' : 'email';
    let r: { fs: { promises: FolderFs }; dir: string } | null = null;
    try {
      r = await this.repo();
    } catch {
      r = null;
    }
    if (value === undefined) {
      const v = (r && (await git.getConfig({ ...r, path: key }) as string | undefined)) ?? this.host.identity.get()[field];
      if (v) io.out(v);
      return v ? 0 : 1;
    }
    this.host.identity.set(field, value);
    if (r) await git.setConfig({ ...r, path: key, value });
    return 0;
  }

  private async pull(io: TerminalIO, signal: AbortSignal): Promise<number> {
    const r = await this.repo();
    this.needToken();
    const branch = await this.branchName(r);
    const dirty = (await this.rows(r)).filter((x) => x.head === 1 && (x.work !== 1 || x.stage !== 1));
    if (dirty.length) {
      throw new Fail(`error: commit your changes before pulling:\n  ${dirty.map((d) => d.file).join('\n  ')}\n(git commit -am "message", then git pull)`);
    }
    const author = await this.author(r);
    await git.fetch({
      ...r, http, corsProxy: this.host.relay(), remote: 'origin', ref: branch, singleBranch: true, ...this.auth(),
      onProgress: () => { if (signal.aborted) throw new Fail('Stopped.'); },
    });
    const theirs = `refs/remotes/origin/${branch}`;
    const before = await git.resolveRef({ ...r, ref: 'HEAD' });
    try {
      const res = await git.merge({ ...r, ours: branch, theirs, fastForward: true, abortOnConflict: false, author, message: `Merge origin/${branch}` });
      if (res.alreadyMerged) {
        io.out('Already up to date.');
        return 0;
      }
      await git.checkout({ ...r, ref: branch });
      io.out(res.fastForward ? `Fast-forward ${before.slice(0, 7)}..${(res.oid ?? '').slice(0, 7)}` : `Merged your team's commits (${(res.oid ?? '').slice(0, 7)}).`);
      await this.host.onFilesChanged('all');
      return 0;
    } catch (err) {
      const e = err as { code?: string; data?: { filepaths?: string[] } };
      if (e.code !== 'MergeConflictError') throw err;
      await r.fs.promises.writeFile('/.git/MERGE_HEAD', `${await git.resolveRef({ ...r, ref: theirs })}\n`);
      io.err('CONFLICT: you and a teammate changed the same lines in:');
      (e.data?.filepaths ?? []).forEach((f) => io.err(`  ${f}`));
      io.err('Open the file: keep the right lines between <<<<<<< and >>>>>>> and delete the marker lines.');
      io.err('Then: git add -A, git commit -m "merge", git push.');
      await this.host.onFilesChanged(e.data?.filepaths ?? 'all');
      return 1;
    }
  }

  private async push(io: TerminalIO, signal: AbortSignal): Promise<number> {
    const r = await this.repo();
    this.needToken();
    const branch = await this.branchName(r);
    if (await this.mergeHead(r)) throw new Fail('Finish the merge first: fix the conflicts, git add -A, git commit -m "merge".');
    const res = await git.push({
      ...r, http, corsProxy: this.host.relay(), remote: 'origin', ref: branch, ...this.auth(),
      onProgress: () => { if (signal.aborted) throw new Fail('Stopped.'); },
    });
    if (!res.ok) throw new Fail(`Push failed: ${res.error ?? 'GitHub did not accept it'}.`);
    const url = (await git.listRemotes({ ...r })).find((x) => x.remote === 'origin')?.url ?? '';
    io.out(`To ${url}`);
    io.out(`   ${branch} -> ${branch}`);
    return 0;
  }
}

/**
 * Is `text` exactly the content of `filepath` in some commit of this repository (any local or
 * origin branch, newest 1000 commits each)? Load changes on graded tasks only accepts those.
 */
export async function isCommitted(folder: DirLike, filepath: string, text: string): Promise<'yes' | 'no' | 'not-a-repo'> {
  const fs = new FolderFs(folder).client;
  const r = { fs, dir: DIR };
  try {
    await fs.promises.stat('/.git/HEAD');
  } catch {
    return 'not-a-repo';
  }
  const { oid: want } = await git.hashBlob({ object: new TextEncoder().encode(text) });
  const refs = [
    ...(await git.listBranches({ ...r }).catch(() => [] as string[])),
    ...(await git.listBranches({ ...r, remote: 'origin' }).catch(() => [] as string[])).filter((b) => b !== 'HEAD').map((b) => `refs/remotes/origin/${b}`),
  ];
  const seen = new Set<string>();
  for (const ref of refs) {
    const commits = await git.log({ ...r, ref, depth: 1000 }).catch(() => []);
    for (const c of commits) {
      if (seen.has(c.oid)) continue;
      seen.add(c.oid);
      try {
        const { oid } = await git.readBlob({ ...r, oid: c.oid, filepath });
        if (oid === want) return 'yes';
      } catch {
        // not in that commit
      }
    }
  }
  return 'no';
}
