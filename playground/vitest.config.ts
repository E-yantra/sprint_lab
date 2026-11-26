import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/exercises/**/*.test.ts', 'tests/python/**/*.test.ts', 'tests/firmware/**/*.test.ts'],
    testTimeout: 30_000,
    // The shared test helpers (@simlab/core/tests/helpers) open this package's exercises.
    env: { SIMLAB_EXERCISES: fileURLToPath(new URL('./exercises', import.meta.url)) },
  },
});
