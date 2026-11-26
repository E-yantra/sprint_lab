import { expect, test, type Page } from '@playwright/test';
import { FLOOR_SCENE, openTidyBot, pythonZip, terminalInput, zip } from './helpers';
import { readFileSync } from 'node:fs';

const pythonExercise = (body = '## Try\n') => pythonZip('py-ex.zip', 'Python Exercise', 'import rclpy\n\nprint("hello")\n', body);
const editorText = (page: Page) => page.locator('.editor-host .cm-content').innerText();

test('the default exercise opens in the workbench: Explorer, Instructions, Terminal, the SO-101 in 3D and six Joints', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await expect(page.locator('#error')).toBeHidden();
  // floor + 20 visual SO-101 geoms
  await expect.poll(() => page.evaluate(() => window.simLab?.mirror?.meshCount ?? 0)).toBeGreaterThanOrEqual(20);
  await page.screenshot({ path: 'test-results/01-meet-your-tidy-bot.png' });
  await expect(page.locator('#exercise-list [data-id="lerobot-so101/01-meet-your-tidy-bot"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Instructions' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#instructions h2').first()).toHaveText('Goal');
  await expect(page.locator('#file-list li')).toHaveText(['mdexercise.md', 'xmlscene.xml', 'xmlso101.xml', 'xmlso101_tabletop.xml']);
  await expect(page.locator('#joints input[data-actuator]')).toHaveCount(6);
  await expect(page.locator('.terminal-panel .panel-title')).toHaveText('TERMINAL');
  await page.locator('#exercise-list [data-id="lerobot-so101/02-helping-hand"]').click();
  await expect(page.locator('#title')).toHaveText('Helping Hand');
  await page.screenshot({ path: 'test-results/workbench.png' });
});

test('a dropped bare scene shows only the Instructions tab, saying there are none', async ({ page }) => {
  await openTidyBot(page);
  await page.locator('#open-zip').setInputFiles(zip('bare.zip', { 'scene.xml': FLOOR_SCENE }));
  await expect(page.locator('#title')).toHaveText('bare');
  await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.locator('#instructions')).toHaveText('This scene has no instructions.');
  await expect(page.locator('#instructions button.copy-code')).toHaveCount(0);
  await expect(page.locator('#file-list li')).toHaveText(['xmlscene.xml']);
});

test('the terminal runs ros2 commands and shows ROS logs, which Logs can hide', async ({ page }) => {
  await openTidyBot(page);
  const input = terminalInput(page);
  await input.fill('ros2 topic list');
  await input.press('Enter');
  await expect(page.locator('.terminal-panel .terminal-output')).toContainText('/joint_states');
  await input.fill('ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand "{command: {name: [elbow_flex], position: [1.0]}}"');
  await input.press('Enter');
  await expect(page.locator('.terminal-panel .terminal-output')).toContainText('Goal was rejected.');
  const log = page.locator('.terminal-output .log.error').filter({ hasText: '[gripper_controller]: Gripper goal names [elbow_flex]' });
  await expect(log).toBeVisible();
  await page.getByLabel('Logs').uncheck();
  await expect(log).toBeHidden();
  await page.getByLabel('Logs').check();
  await expect(log).toBeVisible();
  await input.fill('ros2 to');
  await input.press('Tab');
  await expect(input).toHaveValue('ros2 topic ');
});

test('a Python exercise opens its starter tab; it autosaves, resets and downloads', async ({ page }) => {
  await openTidyBot(page);
  await page.locator('#open-zip').setInputFiles(pythonExercise());
  await expect(page.locator('#title')).toHaveText('Python Exercise');
  await expect(page.locator('#exercise-list li.custom')).toHaveText('Custom: py-ex');
  await expect(page.getByRole('tab', { name: 'Instructions' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'main.py' }).click();
  await expect.poll(() => editorText(page)).toContain('print("hello")');
  await page.locator('.editor-host .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('x = 42');
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage)
    .some((k) => k.startsWith('simlab.code.') && (localStorage.getItem(k) ?? '').includes('x = 42')))).toBe(true);
  await page.reload();
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await page.locator('#open-zip').setInputFiles(pythonExercise());
  await page.getByRole('tab', { name: 'main.py' }).click();
  await expect.poll(() => editorText(page)).toContain('x = 42');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect.poll(() => editorText(page)).not.toContain('x = 42');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0); // eLSI-Sprint: no download button
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeDisabled();
});

test('Copy to editor fills the starter; FILES opens the scene read-only', async ({ page }) => {
  await openTidyBot(page);
  await page.locator('#open-zip').setInputFiles(pythonExercise('## Try\n\n```python\nprint("from the instructions")\n```\n'));
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'main.py' })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => editorText(page)).toContain('print("from the instructions")');
  await page.locator('#file-list li[data-path="scene.xml"]').click();
  await expect(page.getByRole('tab', { name: 'scene.xml' })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => editorText(page)).toContain('<mujoco>');
  await page.locator('.editor-host .cm-content').click();
  await page.keyboard.type('XYZ');
  await expect.poll(() => editorText(page)).not.toContain('XYZ');
  await page.locator('#file-list li[data-path="exercise.md"]').click();
  await expect(page.getByRole('tab', { name: 'Instructions' })).toHaveAttribute('aria-selected', 'true');
});

test('the Explorer collapses and comes back; dividers resize and collapse panes', async ({ page }) => {
  await openTidyBot(page);
  await page.locator('#explorer-toggle').click();
  await expect(page.locator('#workbench')).toHaveClass(/explorer-collapsed/);
  await page.locator('#explorer-reopen').click();
  await expect(page.locator('#workbench')).not.toHaveClass(/explorer-collapsed/);
  const right = page.locator('#right');
  const before = (await right.boundingBox())!.width;
  const handle = (await page.locator('#right-handle').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 200);
  await page.mouse.down();
  await page.mouse.move(handle.x - 120, handle.y + 200, { steps: 5 });
  await page.mouse.up();
  expect((await right.boundingBox())!.width).toBeGreaterThan(before + 100);
  await page.locator('#terminal-handle').dblclick();
  await expect(page.locator('#middle')).toHaveClass(/terminal-collapsed/);
});

test('a zip of a published exercise opens, its shared robot paths included', async ({ page }) => {
  const dir = 'exercises/lerobot-so101/01-meet-your-tidy-bot';
  const files = Object.fromEntries(['exercise.md', 'scene.xml'].map((f) => [f, readFileSync(`${dir}/${f}`, 'utf8')]));
  expect(files['exercise.md']).toContain('../../../robots/so101/');
  await openTidyBot(page);
  await page.locator('#open-zip').setInputFiles(zip('01-meet-your-tidy-bot.zip', files));
  await expect(page.locator('#exercise-list li.custom')).toHaveText('Custom: 01-meet-your-tidy-bot');
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await expect(page.locator('#joints input[data-actuator]')).toHaveCount(6);
  await expect(page.locator('#error')).toBeHidden();
});
