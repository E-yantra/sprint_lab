import { expect, test } from '@playwright/test';
import { clickToClose, openTidyBot, pythonZip } from './helpers';

const pyZip = (name: string, starter: string, body = '## Goal\n') => pythonZip(`${name}.zip`, name, starter, body);

test('the editor pops out with its tabs and comes back intact', async ({ page }) => {
  await openTidyBot(page);
  await page.locator('#open-zip').setInputFiles(pyZip('one', 'print(1)\n'));
  await page.getByRole('tab', { name: 'main.py' }).click();
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('.editor-tools [data-action="popout"]').click()]);
  await expect(page.locator('#editor-slot .popout-away')).toContainText('The editor is in its own window.');
  await expect(popup.getByRole('tab', { name: 'main.py' })).toHaveAttribute('aria-selected', 'true');
  await popup.locator('.cm-content').click();
  await popup.keyboard.press('Control+End');
  await popup.keyboard.type('y = 7');
  await expect.poll(() => popup.locator('.cm-content').innerText()).toContain('y = 7');
  await popup.close();
  await expect(page.locator('#editor-slot .editor-group')).toBeVisible();
  await expect.poll(() => page.locator('.editor-host .cm-content').innerText()).toContain('y = 7');
});

test('the terminal pops out, keeps its history, and still shows ROS logs', async ({ page }) => {
  await openTidyBot(page);
  await page.getByLabel('Terminal command').fill('ros2 node list');
  await page.getByLabel('Terminal command').press('Enter');
  await expect(page.locator('.terminal-output')).toContainText('/arm_controller');
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('.terminal-panel [data-action="popout"]').click()]);
  await expect(page.locator('#terminal-slot .popout-away')).toContainText('The terminal is in its own window.');
  await expect(popup.locator('.terminal-output')).toContainText('/arm_controller');
  await popup.getByLabel('Terminal command').fill('ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand "{command: {name: [elbow_flex], position: [1.0]}}"');
  await popup.getByLabel('Terminal command').press('Enter');
  await expect(popup.locator('.terminal-output .log.error')).toContainText('[gripper_controller]');
  await clickToClose(popup, '[data-action="popout"]'); // ⇲ Dock
  await expect(page.locator('#terminal-slot .terminal-panel')).toBeVisible();
  await expect(page.locator('.terminal-output')).toContainText('Goal was rejected.');
});

test('a popped-out editor follows exercise changes', async ({ page }) => {
  await openTidyBot(page);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('.editor-tools [data-action="popout"]').click()]);
  await expect(popup.locator('#instructions h2').first()).toHaveText('Goal');
  await page.locator('#open-zip').setInputFiles(pyZip('two', 'print("popped")\n', '## Popped task\n'));
  await expect(popup.locator('#instructions h2').first()).toHaveText('Popped task');
  await popup.getByRole('tab', { name: 'main.py' }).click();
  await expect.poll(() => popup.locator('.cm-content').innerText()).toContain('print("popped")');
});

test('the 3D view pops out, keeps simulating, and docks back', async ({ page }) => {
  await openTidyBot(page);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('#popout-view').click()]);
  await expect(page.locator('.stage .popout-away')).toContainText('The 3D view is in its own window.');
  await expect(popup.locator('canvas')).toHaveCount(1);
  const out = await page.evaluate(() => window.simLab!.ros2!(
    'ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand "{command: {name: [gripper], position: [1.2]}}"',
    15000,
  ));
  expect(out).toContain('Goal finished with status: SUCCEEDED');
  await clickToClose(popup, '#popout-view');
  await expect(page.locator('#view-host canvas')).toHaveCount(1);
  expect(await page.evaluate(() => window.simLab!.viewer!.renderer.getContext().isContextLost())).toBe(false);
  await expect.poll(async () => parseFloat((await page.locator('[data-readout="gripper"]').textContent()) ?? 'NaN')).toBeGreaterThan(60);
});

test("closing the 3D pop-out with the window's close button brings it back alive", async ({ page }) => {
  await openTidyBot(page);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('#popout-view').click()]);
  await expect(popup.locator('canvas')).toHaveCount(1);
  await popup.close();
  await expect(page.locator('#view-host canvas')).toHaveCount(1);
  expect(await page.evaluate(() => window.simLab!.viewer!.renderer.getContext().isContextLost())).toBe(false);
  const t0 = await page.evaluate(() => window.simLab!.session.current!.sim.time);
  // The main window's animation frames resume once the browser brings it back (up to ~2 s under load).
  await expect.poll(() => page.evaluate(() => window.simLab!.session.current!.sim.time)).toBeGreaterThan(t0);
});

test('a blocked pop-up explains itself and nothing moves', async ({ page }) => {
  await openTidyBot(page);
  await page.evaluate(() => { window.open = () => null; });
  await page.locator('.terminal-panel [data-action="popout"]').click();
  await expect(page.locator('#error')).toContainText('Allow pop-ups for this site');
  await expect(page.locator('#terminal-slot .terminal-panel')).toHaveCount(1);
});
