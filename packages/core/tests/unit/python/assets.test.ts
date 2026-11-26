import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { NUMPY_WHEEL, OPENCV_WHEEL, PYODIDE_FILES, PYODIDE_VERSION, pythonAssets, pythonFileUrls } from '../../../src/python/assets';
import { dependencyPath, repoPath } from '../../helpers';

it('names the pinned Pyodide and the numpy wheel from its lock file', () => {
  const pkg = JSON.parse(readFileSync(repoPath('package.json'), 'utf8')) as { dependencies: Record<string, string> };
  expect(pkg.dependencies.pyodide).toBe(PYODIDE_VERSION);
  const lock = JSON.parse(readFileSync(dependencyPath('pyodide', 'pyodide-lock.json'), 'utf8')) as {
    info: { python: string }; packages: Record<'numpy' | 'opencv-python', { file_name: string; version: string }>;
  };
  expect(lock.info.python).toBe('3.14.2');
  expect(lock.packages.numpy.version).toBe('2.4.6');
  expect(lock.packages.numpy.file_name).toBe(NUMPY_WHEEL);
  expect(lock.packages['opencv-python'].file_name).toBe(OPENCV_WHEEL);
});

it('serves every Python file from the app itself, under the page base', () => {
  expect(pythonAssets('https://lab.test/app/')).toEqual({
    indexURL: 'https://lab.test/app/vendor/pyodide/',
    libraryURL: 'https://lab.test/app/vendor/python/simlab.zip',
    interfacesURL: 'https://lab.test/app/vendor/ros/interfaces.json',
  });
  const urls = pythonFileUrls('https://lab.test/app/');
  expect(urls).toContain(`https://lab.test/app/vendor/pyodide/${NUMPY_WHEEL}`);
  expect(urls).toContain('https://lab.test/app/vendor/pyodide/pyodide.asm.wasm');
  expect(urls).toContain('https://lab.test/app/vendor/python/simlab.zip');
  expect(urls).toHaveLength(PYODIDE_FILES.length + 3);
  // OpenCV (10.7 MB) is fetched, and then kept offline, only by exercises that import cv2.
  expect(urls.some((u) => u.endsWith(OPENCV_WHEEL))).toBe(false);
});

it('npm install copied Pyodide and downloaded numpy and OpenCV into public/vendor/pyodide', () => {
  for (const f of [...PYODIDE_FILES, NUMPY_WHEEL, OPENCV_WHEEL]) expect(existsSync(repoPath('public/vendor/pyodide', f)), f).toBe(true);
});
