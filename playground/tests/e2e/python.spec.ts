import { expect, test, type Page } from '@playwright/test';
import { pythonReady, pythonState, terminal } from './helpers';

test.describe.configure({ timeout: 120_000 });

const run = (page: Page) => page.locator('.editor-group [data-action="run"]');
const stop = (page: Page) => page.locator('.editor-group [data-action="stop"]');
const joint = (page: Page, name: string) =>
  page.evaluate((j) => window.simLab!.session.current!.sim.getJoints()[j], name);

async function openReady(page: Page, id: string) {
  await page.goto(`./?exercise=${id}`);
  await expect(page.locator('#exercise-list [aria-selected="true"]')).toHaveAttribute('data-id', id);
  await pythonReady(page);
  await expect(run(page)).toBeEnabled();
}

async function replaceStarter(page: Page, code: string) {
  await page.getByRole('tab', { name: /main\.py/ }).click();
  await page.locator('.editor-host .cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(code);
}

test('Run makes the arm move, its logs reach the terminal, its node is in the graph, and the sliders are read-only meanwhile', async ({ page }) => {
  await openReady(page, 'lerobot-so101/05-the-chatterbox');
  const before = await joint(page, 'wrist_flex');
  await run(page).click();
  await expect(terminal(page)).toContainText('▶ Running main.py');
  await expect(page.locator('.driven-note')).toBeVisible();
  await expect(page.locator('#slider-shoulder_pan')).toBeDisabled();
  await expect(terminal(page)).toContainText('[chatterbox]: shoulder_lift =', { timeout: 60_000 });
  await expect(terminal(page)).toContainText('[chatterbox]: Sent pose 0', { timeout: 60_000 });
  await expect.poll(async () => Math.abs((await joint(page, 'wrist_flex')) - before), { timeout: 60_000 }).toBeGreaterThan(0.05);
  const nodes = await page.evaluate(() => window.simLab!.ros2!('ros2 node list'));
  expect(nodes.split('\n')).toContain('/chatterbox');
  await stop(page).click();
  await expect(terminal(page)).toContainText('■ main.py');
  await expect(page.locator('.driven-note')).toBeHidden();
  await expect(page.locator('#slider-shoulder_pan')).toBeEnabled();
});

test('an action\'s feedback appears in the terminal', async ({ page }) => {
  await openReady(page, 'lerobot-so101/06-first-toy-in-the-box');
  await run(page).click();
  await expect(terminal(page)).toContainText('[waver]: Wave accepted', { timeout: 60_000 });
  await expect(terminal(page)).toContainText('[waver]: wrist_flex tracking error:', { timeout: 60_000 });
  await stop(page).click();
});

// That Stop interrupts rather than forces is checked in tests/python/runtime.test.ts; a busy machine slows the page.
test('Stop ends `while True: pass`', async ({ page }) => {
  await openReady(page, 'lerobot-so101/05-the-chatterbox');
  await replaceStarter(page, 'while True:\n    pass\n');
  await run(page).click();
  await expect.poll(() => pythonState(page)).toBe('running');
  await stop(page).click();
  await expect(terminal(page)).toContainText('■ main.py stopped', { timeout: 10_000 });
  await expect(terminal(page)).not.toContainText('stopped forcibly');
  await expect(run(page)).toBeEnabled();
});

test('a failing run shows the traceback and marks the line', async ({ page }) => {
  await openReady(page, 'lerobot-so101/05-the-chatterbox');
  await replaceStarter(page, 'x = 1\nraise ValueError("boom")\n');
  await run(page).click();
  await expect(terminal(page)).toContainText('ValueError: boom');
  await expect(terminal(page)).toContainText('File "main.py", line 2');
  await expect(page.locator('.cm-error-line')).toHaveText('raise ValueError("boom")');
});
