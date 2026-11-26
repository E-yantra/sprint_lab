/**
 * Offline cache: after the first visit, the service worker (public/sw.js)
 * keeps every file the app needs on this device, so flaky venue Wi-Fi does
 * not stop the simulator. Registered in production builds only.
 */
import { httpFetchBytes, loadExerciseFromUrl, type FetchBytes } from './exercise/loader';

export function registerOfflineCache(): void {
  if (!('serviceWorker' in navigator)) return;
  // The cache is a bonus: the app works the same without it.
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}

/** URLs the given exercises need (exercise.md, listings, scene, meshes), recorded while fetching them. */
export async function exerciseFileUrls(exerciseUrls: string[], fetchBytes: FetchBytes): Promise<string[]> {
  const urls: string[] = [];
  const recording: FetchBytes = (url) => {
    urls.push(url);
    return fetchBytes(url);
  };
  for (const url of exerciseUrls) {
    try {
      await loadExerciseFromUrl(url, recording);
    } catch {
      // A broken exercise is reported when someone opens it; keep the rest.
    }
  }
  return urls;
}

/**
 * Ask the service worker to keep everything needed offline: what this page
 * already downloaded plus every listed exercise's files. Those come from the
 * browser's HTTP cache, so nothing is downloaded twice. extraUrls are files
 * not fetched yet that must work offline too (Python).
 */
export async function warmOfflineCache(exerciseUrls: string[], extraUrls: string[] = []): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.ready;
  const urls = new Set<string>([location.href]);
  for (const entry of performance.getEntriesByType('resource')) {
    if (entry.name.startsWith(location.origin)) urls.add(entry.name);
  }
  for (const url of await exerciseFileUrls(exerciseUrls, httpFetchBytes)) urls.add(url);
  for (const url of extraUrls) urls.add(url);
  registration.active?.postMessage({ type: 'warm', urls: [...urls] });
}
