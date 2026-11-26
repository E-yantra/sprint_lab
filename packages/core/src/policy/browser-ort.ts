/**
 * onnxruntime-web for the page: the wasm-only build, one thread (no cross-origin isolation needed,
 * and policies this small gain nothing from threads). Vite emits the .wasm as an asset; it is only
 * downloaded when the first policy is opened.
 */
import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import type { Ort } from './policy';

/** For the offline cache: the runtime's wasm, fetched on first use. */
export const ORT_WASM_URL: string = wasmUrl;

let configured = false;

export function browserOrt(): Ort {
  if (!configured) {
    ort.env.wasm.wasmPaths = { wasm: wasmUrl };
    ort.env.wasm.numThreads = 1;
    configured = true;
  }
  return ort as unknown as Ort;
}
