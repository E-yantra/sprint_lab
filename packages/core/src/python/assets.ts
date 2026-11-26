/** Where the app serves Python from: all same-origin (scripts/sync-pyodide.mjs, scripts/pack-python.mjs). */

export const PYODIDE_VERSION = '314.0.7';
/** numpy's wheel, as named in Pyodide's lock file (tests check they agree). */
export const NUMPY_WHEEL = 'numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl';
/** OpenCV's wheel (Hola the Explorer's camera tasks import cv2): loaded, and then kept offline, only when imported. */
export const OPENCV_WHEEL = 'opencv_python-4.11.0.86-cp314-cp314-pyemscripten_2026_0_wasm32.whl';
export const PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];

export interface PythonAssets {
  /** Pyodide's folder (with a trailing slash). */
  indexURL: string;
  /** Our rclpy and helpers, packed from python/. */
  libraryURL: string;
  /** The ROS message registry the page uses too. */
  interfacesURL: string;
}

export function pythonAssets(base: string): PythonAssets {
  return {
    indexURL: new URL('vendor/pyodide/', base).href,
    libraryURL: new URL('vendor/python/simlab.zip', base).href,
    interfacesURL: new URL('vendor/ros/interfaces.json', base).href,
  };
}

/** Every file Python may need, so the offline cache can keep them. */
export function pythonFileUrls(base: string): string[] {
  const { indexURL, libraryURL, interfacesURL } = pythonAssets(base);
  return [...PYODIDE_FILES, NUMPY_WHEEL].map((f) => new URL(f, indexURL).href).concat(libraryURL, interfacesURL);
}
