import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // Page boot (engine + meshes, software WebGL) can pass 5 s when several
  // workers and pop-out windows render at once.
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:4173/',
    // System Chrome with SwiftShader: WebGL works without a GPU (CI, headless).
    channel: 'chrome',
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
    // The offline-cache service worker is tested on its own (it opts back in);
    // elsewhere it would hide page.route() interception and slow-down tricks.
    serviceWorkers: 'block',
  },
  webServer: [
    {
      // The site as GitHub Pages gets it: the playground built with core, into the repo's dist/.
      command: 'npm run build && simlab preview --out ../dist --host 127.0.0.1 --port 4173',
      url: 'http://127.0.0.1:4173/',
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
    {
      // dist/ without isolation headers (like GitHub Pages): the service worker must add them.
      command: 'node tests/e2e/plain-server.mjs 4174',
      url: 'http://127.0.0.1:4174/',
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
