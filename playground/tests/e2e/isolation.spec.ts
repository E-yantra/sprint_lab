import { expect, test } from '@playwright/test';

const PLAIN = 'http://127.0.0.1:4174/';

test.describe('service worker isolation', () => {
  test.use({ serviceWorkers: 'allow' });
  test.describe.configure({ timeout: 180_000 });

  test('on a server without isolation headers the page reloads once into isolation, and Python runs, also offline', async ({ page, context }) => {
    await page.goto(`${PLAIN}?exercise=lerobot-so101/05-the-chatterbox`);
    // The service worker installs, takes control and the page reloads itself once.
    await expect.poll(() => page.evaluate(() => crossOriginIsolated).catch(() => false), { timeout: 60_000 }).toBe(true);
    await expect.poll(() => page.evaluate(() => window.simLab?.python?.state() ?? 'none').catch(() => 'none'), { timeout: 60_000 })
      .toBe('ready');
    await page.locator('.editor-group [data-action="run"]').click();
    await expect(page.locator('.terminal-panel')).toContainText('[chatterbox]: Sent pose 0', { timeout: 60_000 });
    await page.locator('.editor-group [data-action="stop"]').click();

    // Wait until the service worker keeps Python (engine, stdlib, our library) for offline use.
    await expect.poll(() => page.evaluate(async () => {
      const need = ['vendor/pyodide/pyodide.asm.wasm', 'vendor/pyodide/python_stdlib.zip', 'vendor/python/simlab.zip'];
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        const hits = await Promise.all(need.map((p) => cache.match(new URL(p, document.baseURI).href)));
        if (hits.every(Boolean)) return true;
      }
      return false;
    }), { timeout: 60_000 }).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect.poll(() => page.evaluate(() => window.simLab?.python?.state() ?? 'none').catch(() => 'none'), { timeout: 60_000 })
      .toBe('ready');
    await page.locator('.editor-group [data-action="run"]').click();
    await expect(page.locator('.terminal-panel')).toContainText('[chatterbox]: Sent pose 0', { timeout: 60_000 });
  });
});
