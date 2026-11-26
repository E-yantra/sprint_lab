// The Python worker for tests: the app's worker code (Node strips its types) in a worker thread.
import { readFile } from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';
import { loadPyodide } from 'pyodide';
import { startWorker } from '../../src/python/worker-core.ts';

startWorker(
  { post: (message) => parentPort.postMessage(message), listen: (handler) => parentPort.on('message', handler) },
  (options) => loadPyodide(options),
  async (path) => new Uint8Array(await readFile(path)),
);
