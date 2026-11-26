/** Browser entry of the Python worker (a module worker); the logic is in worker-core.ts. */
import { startWorker, type BootMessage, type LoadPyodide, type RunMessage, type WorkerMessage } from './worker-core.ts';

const scope = self as unknown as {
  postMessage(message: WorkerMessage): void;
  onmessage: ((event: { data: BootMessage | RunMessage }) => void) | null;
};

// Pyodide is served by the app (vendor/pyodide/), not bundled.
const load: LoadPyodide = async ({ indexURL }) => {
  const mod = (await import(/* @vite-ignore */ `${indexURL}pyodide.mjs`)) as { loadPyodide: LoadPyodide };
  return mod.loadPyodide({ indexURL });
};

startWorker(
  {
    post: (message) => scope.postMessage(message),
    listen: (handler) => {
      scope.onmessage = (event) => handler(event.data);
    },
  },
  load,
  async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not download ${url} (HTTP ${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  },
);
