// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { normalizeRepoUrl, RepoLink } from '../../../src/ui/repo-link';
import { memoryStorage } from '../../helpers';

describe('MY CODE GitHub repo link', () => {
  it.each([
    ['https://github.com/eyantra-elsi/elsi-sprint-2-code-group-12', 'https://github.com/eyantra-elsi/elsi-sprint-2-code-group-12'],
    ['https://github.com/eyantra-elsi/elsi-sprint-2-code-group-12.git', 'https://github.com/eyantra-elsi/elsi-sprint-2-code-group-12'],
    ['github.com/a/b/tree/main/e-yugma', 'https://github.com/a/b'],
    ['  https://www.github.com/a/b/  ', 'https://github.com/a/b'],
  ])('accepts %s', (text, url) => {
    expect(normalizeRepoUrl(text)).toBe(url);
  });

  it.each(['javascript:alert(1)', 'https://evil.example/github.com/a/b', 'https://github.com/a', 'https://github.com/a/..', 'ftp://github.com/a/b'])('refuses %s', (text) => {
    expect(normalizeRepoUrl(text)).toBeNull();
  });

  it('Add opens a paste box; Save keeps the address as a link; a bad one gets a hint; Remove forgets it', () => {
    const storage = memoryStorage();
    const box = new RepoLink(document, storage);
    const q = (sel: string) => box.element.querySelector<HTMLElement>(sel)!;
    const input = q('input') as HTMLInputElement;
    expect(q('[data-action="repo-add"]').hidden).toBe(false);
    expect(q('.repo-link-form').hidden).toBe(true);
    q('[data-action="repo-add"]').click();
    expect(q('.repo-link-form').hidden).toBe(false);
    input.value = 'not a repo';
    q('[data-action="repo-save"]').click();
    expect(q('.repo-link-message').hidden).toBe(false);
    expect(storage.map.has('simlab.githubRepo')).toBe(false);
    input.value = 'https://github.com/org/repo.git';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const link = q('a') as HTMLAnchorElement;
    expect(q('.repo-link-saved').hidden).toBe(false);
    expect(link.href).toBe('https://github.com/org/repo');
    expect(link.textContent).toContain('repo on GitHub');
    expect(link.rel).toContain('noopener');
    expect(storage.map.get('simlab.githubRepo')).toBe('https://github.com/org/repo');
    expect((new RepoLink(document, storage).element.querySelector('a') as HTMLAnchorElement).href).toBe('https://github.com/org/repo');
    q('[data-action="repo-remove"]').click();
    expect(storage.map.has('simlab.githubRepo')).toBe(false);
    expect(q('[data-action="repo-add"]').hidden).toBe(false);
  });
});
