import { expect, test } from '@playwright/test';

test('the SO-101 offers its wrist and room cameras, its blocks to follow, and no readouts', async ({ page }) => {
  await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
  await expect(page.locator('input[data-actuator]')).toHaveCount(6);
  await expect(page.locator('select[data-view] option')).toHaveText([
    'Orbit camera', 'Follow red_cube', 'Follow green_cube', 'Follow blue_cube', 'Follow yellow_cube',
    'Camera: front', 'Camera: top', 'Camera: wrist_cam',
  ]);
  await page.locator('select[data-inset]').selectOption({ label: 'Inset: wrist_cam' });
  await expect(page.locator('.inset-frame')).toHaveText('wrist_cam');
  // The blocks are free bodies, so the POSE readouts list them; the scene has no sensors.
  await expect(page.locator('#readouts table[data-readouts="pose"]')).toBeVisible();
  await expect(page.locator('#readouts table[data-readouts="sensors"]')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/so101-wrist-inset.png' });
});
