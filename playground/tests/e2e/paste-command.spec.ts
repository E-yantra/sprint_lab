import { expect, test } from '@playwright/test';

test('a terminal command in the instructions pastes into the terminal; Enter runs it', async ({ page }) => {
  await page.goto('./?exercise=lerobot-so101/05-the-chatterbox');
  await expect(page.locator('#title')).toHaveText('The Chatterbox');
  const paste = page.getByRole('button', { name: 'Paste into the terminal: ros2 node list' });
  await expect(paste).toBeVisible();
  await paste.click();
  const prompt = page.getByLabel('Terminal command');
  await expect(prompt).toHaveValue('ros2 node list');
  await expect(prompt).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.terminal-output')).toContainText('/joint_state_broadcaster');
  await page.locator('#instructions').screenshot({ path: 'test-results/paste-buttons.png' });
});
