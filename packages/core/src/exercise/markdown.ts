/**
 * Markdown -> HTML for exercise instructions. Participants may load zips from
 * others, so raw HTML is escaped and only http(s)/mailto/relative URLs survive.
 */
import { Marked, type Tokens } from 'marked';
import { isDemoName } from '../ui/demos';

export type ResolveAsset = (path: string) => string | undefined;

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const SAFE_SCHEMES = ['http', 'https', 'mailto'];

/**
 * A URL safe to put in href/src, or null. blob: URLs (dropped files) are only
 * allowed for <img>: a dropped SVG opened as a page would run its script in
 * the app's origin.
 */
export function safeHref(
  href: string,
  resolve: ResolveAsset,
  allowBlob = false,
): { url: string; external: boolean } | null {
  // Browsers strip control characters and spaces from URLs ("java\tscript:" -> "javascript:").
  const h = href.replace(/[\u0000- \u007f]/g, '');
  if (h === '') return null;
  if (h.startsWith('#')) return { url: h, external: false };
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(h)?.[1]?.toLowerCase();
  if (scheme) return SAFE_SCHEMES.includes(scheme) ? { url: h, external: true } : null;
  const url = resolve(h);
  if (url === undefined) return null;
  const resolvedScheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  const allowed = allowBlob ? ['http', 'https', 'blob'] : ['http', 'https'];
  if (resolvedScheme && !allowed.includes(resolvedScheme)) return null;
  return { url, external: false };
}

export function renderMarkdown(body: string, resolve: ResolveAsset): string {
  const marked = new Marked({ gfm: true, async: false });
  marked.use({
    renderer: {
      html(token: Tokens.HTML | Tokens.Tag): string {
        return escapeHtml(token.text);
      },
      // ```demo\n<name>\n``` -> a built-in animated demo (src/ui/demos.ts); unknown names stay a code block.
      code(token: Tokens.Code): string | false {
        const name = token.text.trim();
        if (token.lang?.trim() !== 'demo' || !isDemoName(name)) return false;
        return `<div class="sim-demo" data-demo="${name}" role="group" aria-label="${name} demo"></div>\n`;
      },
      link(token: Tokens.Link): string {
        const text = this.parser.parseInline(token.tokens);
        const safe = safeHref(token.href, resolve);
        if (!safe) return text;
        const title = token.title ? ` title="${escapeHtml(token.title)}"` : '';
        const target = safe.external ? ' target="_blank" rel="noopener noreferrer"' : '';
        return `<a href="${escapeHtml(safe.url)}"${title}${target}>${text}</a>`;
      },
      image(token: Tokens.Image): string {
        const safe = safeHref(token.href, resolve, true);
        if (!safe || safe.url.startsWith('mailto:')) return escapeHtml(token.text);
        if (safe.external) {
          // The page is cross-origin isolated (Python needs it), which blocks images from other websites.
          const label = escapeHtml(token.text || safe.url);
          return `<span class="blocked-image"><a href="${escapeHtml(safe.url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
            + ' (images from other websites cannot be shown here; put the image in the exercise folder)</span>';
        }
        const title = token.title ? ` title="${escapeHtml(token.title)}"` : '';
        return `<img src="${escapeHtml(safe.url)}" alt="${escapeHtml(token.text)}"${title}>`;
      },
    },
  });
  return marked.parse(body) as string;
}
