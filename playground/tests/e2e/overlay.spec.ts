import { expect, test } from '@playwright/test';
import { openTidyBot } from './helpers';

const drawn = (page: import('@playwright/test').Page) => page.evaluate(() => window.simLab!.overlay!.drawn);

test('SO-101: MuJoCo\'s overlays draw when ticked, see through the robot, and stop when all are off', async ({ page }) => {
  await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
  await expect(page.locator('input[data-actuator]')).toHaveCount(6);
  const menu = page.locator('details[data-overlays]');
  await expect(menu.locator('summary')).toHaveText('Overlays');
  expect(await drawn(page)).toBe(0);
  await menu.locator('summary').click();
  await menu.getByLabel('Body frames').check();
  await menu.getByLabel('Contact points').check();
  await menu.getByLabel('Centres of mass').check();
  await expect(menu.locator('summary')).toHaveText('Overlays (3)');
  await expect.poll(() => drawn(page)).toBeGreaterThan(20);
  await menu.getByLabel('See-through robot').check();
  // The arm's materials fade; the floor stays solid.
  const faded = await page.evaluate(() => window.simLab!.mirror!.root.children
    .filter((m) => ((m as import('three').Mesh).material as import('three').Material).transparent).length);
  expect(faded).toBeGreaterThan(5);
  await page.screenshot({ path: 'test-results/so101-overlays.png' });
  for (const label of ['Body frames', 'Contact points', 'Centres of mass', 'See-through robot']) await menu.getByLabel(label).uncheck();
  await expect(menu.locator('summary')).toHaveText('Overlays');
  await expect.poll(() => drawn(page)).toBe(0);
});

test('SO-101: labels name the bodies, collision shapes and convex hulls redraw the arm, islands colour it', async ({ page }) => {
  await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
  await expect(page.locator('input[data-actuator]')).toHaveCount(6);
  const menu = page.locator('details[data-overlays]');
  await menu.locator('summary').click();
  await menu.locator('select[data-labels]').selectOption({ label: 'Body names' });
  await expect.poll(() => page.evaluate(() => window.simLab!.overlay!.labels().map((l) => l.text))).toContain('gripper');
  const meshes = () => page.evaluate(() => window.simLab!.mirror!.root.children.filter((m) => m.visible).length);
  const before = await meshes();
  await menu.getByLabel('Collision shapes').check();
  expect(await meshes()).toBeGreaterThan(before);
  await menu.getByLabel('Convex hulls').check();
  await menu.getByLabel('Constraint islands').check();
  await menu.getByLabel('Body frames').check();
  await menu.getByLabel('Site frames').check();
  await expect.poll(() => page.evaluate(() => window.simLab!.overlay!.islandColors?.size ?? 0)).toBeGreaterThan(0);
  await page.screenshot({ path: 'test-results/so101-labels.png' });
  await menu.locator('select[data-labels]').selectOption('none');
  for (const label of ['Collision shapes', 'Convex hulls', 'Constraint islands', 'Body frames', 'Site frames']) await menu.getByLabel(label).uncheck();
  await expect(menu.locator('summary')).toHaveText('Overlays');
  expect(await meshes()).toBe(before);
  await expect.poll(() => drawn(page)).toBe(0);
});
