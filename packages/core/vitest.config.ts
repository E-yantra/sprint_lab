import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/python/**/*.test.ts', 'tests/firmware/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
