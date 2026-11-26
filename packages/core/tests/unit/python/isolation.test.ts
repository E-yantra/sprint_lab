import { expect, it } from 'vitest';
import { NEEDS_HTTPS, NEEDS_ISOLATION, pythonUnavailable, shouldReloadForIsolation } from '../../../src/python/isolation';
import { memoryStorage } from '../../helpers';

const page = (isSecureContext: boolean, crossOriginIsolated: boolean) => ({ isSecureContext, crossOriginIsolated });

it('says why Python cannot run: insecure page first, then missing isolation', () => {
  expect(pythonUnavailable(page(false, false))).toBe(NEEDS_HTTPS);
  expect(pythonUnavailable(page(true, false))).toBe(NEEDS_ISOLATION);
  expect(pythonUnavailable(page(true, true))).toBeNull();
  expect(NEEDS_HTTPS).toMatch(/https/);
});

it('reloads once when the service worker controls a secure page that is not isolated yet', () => {
  const storage = memoryStorage();
  expect(shouldReloadForIsolation(page(true, false), true, storage, 1_000_000)).toBe(true);
  // The reloaded page is still not isolated (e.g. a broken worker): never loop.
  expect(shouldReloadForIsolation(page(true, false), true, storage, 1_000_500)).toBe(false);
  // A minute later (another visit) it may try again.
  expect(shouldReloadForIsolation(page(true, false), true, storage, 1_070_000)).toBe(true);
});

it('does not reload when isolated, insecure, uncontrolled, or without storage to guard the loop', () => {
  expect(shouldReloadForIsolation(page(true, true), true, memoryStorage(), 0)).toBe(false);
  expect(shouldReloadForIsolation(page(false, false), true, memoryStorage(), 0)).toBe(false);
  expect(shouldReloadForIsolation(page(true, false), false, memoryStorage(), 0)).toBe(false);
  expect(shouldReloadForIsolation(page(true, false), true, null, 0)).toBe(false);
  const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  expect(shouldReloadForIsolation(page(true, false), true, throwing, 0)).toBe(false);
});
