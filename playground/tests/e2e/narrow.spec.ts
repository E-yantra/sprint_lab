import { expect, test } from '@playwright/test';
import { openTidyBot } from './helpers';

test.use({ viewport: { width: 820, height: 900 } });
// Two narrow-screen checks in one test (merged for speed): it needs more than the default 60 s on a loaded machine.
test.describe.configure({ timeout: 120_000 });

test('on a narrow screen the 3D view comes first, the Explorer slides over from ☰, and « or Escape closes it', async ({ page }) => {
  await openTidyBot(page);
  const view = (await page.locator('#view-host').boundingBox())!;
  const editor = (await page.locator('#editor-slot').boundingBox())!;
  expect(view.y).toBeLessThan(editor.y);
  expect(view.width).toBeGreaterThan(700);
  await expect(page.locator('#exercise-list')).not.toBeInViewport();
  await page.locator('#explorer-open').click();
  await expect(page.locator('#exercise-list')).toBeInViewport();
  await page.locator('#exercise-list [data-id="lerobot-so101/02-helping-hand"]').click();
  await expect(page.locator('#title')).toHaveText('Helping Hand');
  await expect(page.locator('#exercise-list')).not.toBeInViewport();
  // « and Escape close the slide-over without collapsing the wide Explorer.
  await page.locator('#explorer-open').click();
  await expect(page.locator('#exercise-list')).toBeInViewport();
  await page.locator('#explorer-toggle').click();
  await expect(page.locator('#exercise-list')).not.toBeInViewport();
  await page.locator('#explorer-open').click();
  await expect(page.locator('#exercise-list')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.locator('#exercise-list')).not.toBeInViewport();
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(page.locator('#workbench')).not.toHaveClass(/explorer-collapsed/);
  await expect(page.locator('#exercise-list')).toBeInViewport();
});
