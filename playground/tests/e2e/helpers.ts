/** Shared steps and builders for the browser tests. */
import { expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

/** A .zip, ready for the Open button's file input (`#open-zip`). */
export const zip = (name: string, files: Record<string, string>) => ({
  name,
  mimeType: 'application/zip',
  buffer: Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))),
});

/** A scene with only a floor. */
export const FLOOR_SCENE = '<mujoco><worldbody><geom type="plane" size="1 1 0.1"/></worldbody></mujoco>';

/** A .zip of a Python exercise titled `title`: the floor scene and its starter, main.py. */
export const pythonZip = (file: string, title: string, starter: string, body = '## Goal\n') => zip(file, {
  'exercise.md': `---\ntitle: ${title}\nscene: scene.xml\npython:\n  starter: main.py\n---\n${body}`,
  'scene.xml': FLOOR_SCENE,
  'main.py': starter,
});

export const terminal = (page: Page) => page.locator('.terminal-panel');
export const terminalInput = (page: Page) => page.getByLabel('Terminal command');
export const pythonState = (page: Page) => page.evaluate(() => window.simLab?.python?.state() ?? 'none');

/** Open Meet Your Tidy-Bot and wait until it shows. */
export async function openTidyBot(page: Page): Promise<void> {
  await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
}

/** Wait until Python has loaded (the first load takes a while). */
export async function pythonReady(page: Page): Promise<void> {
  await expect.poll(() => pythonState(page), { timeout: 60_000 }).toBe('ready');
}

/**
 * Click a button that closes its own pop-up window (Dock). Playwright can report
 * the window closing mid-click as a failed click, so the window's close is what
 * counts: if the click never happened, the window stays open and this times out.
 */
export async function clickToClose(popup: Page, selector: string): Promise<void> {
  await Promise.all([popup.waitForEvent('close'), popup.locator(selector).click().catch(() => undefined)]);
}
