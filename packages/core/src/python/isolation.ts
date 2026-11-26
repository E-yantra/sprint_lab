/**
 * Python needs SharedArrayBuffer, which browsers allow only on secure,
 * cross-origin-isolated pages. GitHub Pages cannot send the isolation
 * headers, so the service worker adds them (public/sw.js) and the page
 * reloads once to pick them up.
 */

export const NEEDS_HTTPS = 'Python needs a secure page. Open this site over https:// (or on http://localhost). '
  + 'The simulator works without it.';
export const NEEDS_ISOLATION = 'Python needs a cross-origin-isolated page, and this one is not. Reload the page. '
  + 'If that does not help, the server must send the headers listed in the README (Hosting).';

const RELOAD_KEY = 'simlab.isolation-reload';
/** At most one isolation reload per minute, so a broken setup can never loop. */
const RELOAD_GUARD_MS = 60_000;

export interface PageState { isSecureContext: boolean; crossOriginIsolated: boolean }
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Why Python cannot run on this page, or null when it can. */
export function pythonUnavailable(page: PageState): string | null {
  if (!page.isSecureContext) return NEEDS_HTTPS;
  if (!page.crossOriginIsolated) return NEEDS_ISOLATION;
  return null;
}

/**
 * Whether to reload so the service worker's headers apply: only on a secure
 * page the service worker controls that is not isolated yet, and only if the
 * last such reload was over a minute ago (records the reload when true).
 */
export function shouldReloadForIsolation(page: PageState, controlled: boolean, storage: StorageLike | null, now: number): boolean {
  if (!page.isSecureContext || page.crossOriginIsolated || !controlled || !storage) return false;
  try {
    const last = Number(storage.getItem(RELOAD_KEY) ?? 0);
    if (now - last < RELOAD_GUARD_MS) return false;
    storage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}
