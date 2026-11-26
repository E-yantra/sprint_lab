/**
 * Normalise a relative path inside an exercise or drop. Returns null when the
 * path is absolute or climbs out of the root, so callers can reject it.
 */
export function normalizePath(p: string): string | null {
  const s = p.replace(/\\/g, '/');
  if (s.startsWith('/') || /^[a-z]:\//i.test(s)) return null;
  const out: string[] = [];
  for (const part of s.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.length > 0 ? out.join('/') : null;
}
