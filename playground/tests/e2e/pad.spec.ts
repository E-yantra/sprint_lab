import { expect, test, type Page } from '@playwright/test';
import { openTidyBot, pythonReady, zip } from './helpers';

test.describe.configure({ timeout: 120_000 });

/** A two-wheeled bot like PacBot's, with a drive pad and a Python starter. */
const BOT = `<mujoco>
  <option timestep="0.002" integrator="implicitfast"/>
  <worldbody>
    <geom type="plane" size="5 5 0.1"/>
    <body name="bot" pos="0 0 0.032">
      <freejoint/>
      <inertial pos="-0.015 0 0" mass="0.3" diaginertia="0.00026 0.0005 0.0006"/>
      <geom type="box" size="0.055 0.05 0.025" mass="0.3"/>
      <geom type="sphere" pos="-0.04 0 -0.022" size="0.008" mass="0.01" friction="0.01 0.005 0.0001"/>
      <body pos="0 0.055 0"><joint name="left_wheel" axis="0 1 0"/><geom type="cylinder" size="0.03 0.01" euler="90 0 0" mass="0.02"/></body>
      <body pos="0 -0.055 0"><joint name="right_wheel" axis="0 1 0"/><geom type="cylinder" size="0.03 0.01" euler="90 0 0" mass="0.02"/></body>
    </body>
  </worldbody>
  <actuator>
    <velocity name="left_wheel" joint="left_wheel" kv="1" ctrlrange="-20 20" forcerange="-0.5 0.5"/>
    <velocity name="right_wheel" joint="right_wheel" kv="1" ctrlrange="-20 20" forcerange="-0.5 0.5"/>
  </actuator>
</mujoco>`;
const padExercise = zip('pad-ex.zip', {
  'exercise.md': '---\ntitle: Pad Exercise\nscene: scene.xml\ncontrols:\n  pad: drive\npython:\n  starter: main.py\n---\n## Drive\n',
  'scene.xml': BOT,
  'main.py': 'import time\nprint("driving")\nwhile True:\n    time.sleep(0.2)\n',
});
const botX = (page: Page) => page.evaluate(() => window.simLab!.session.current!.sim.getBodyPose('bot').position[0]);
/** Let the page draw `n` frames, so a held key has had its chance to drive. */
const frames = (page: Page, n: number) => page.evaluate((count) => new Promise<void>((done) => {
  const step = (left: number) => (left === 0 ? done() : requestAnimationFrame(() => step(left - 1)));
  step(count);
}), n);

async function openPad(page: Page) {
  await openTidyBot(page);
  await page.locator('#open-zip').setInputFiles(padExercise);
  await expect(page.locator('#title')).toHaveText('Pad Exercise');
}

test('W drives the bot forward; the wheels leave the sliders for the pad', async ({ page }) => {
  await openPad(page);
  await expect(page.locator('.pad .stick')).toBeVisible();
  await expect(page.locator('#joints input[data-actuator]')).toHaveCount(0);
  await page.locator('#viewport').click();
  await page.keyboard.down('KeyW');
  await expect(page.locator('.pad button[data-code="KeyW"]')).toHaveClass(/held/);
  await expect(page.locator('.pad-readout')).toHaveText('left_wheel 10.0 · right_wheel 10.0');
  await expect.poll(() => botX(page), { timeout: 10_000 }).toBeGreaterThan(0.05);
  await page.keyboard.up('KeyW');
  await expect(page.locator('.pad-readout')).toHaveText('left_wheel 0.0 · right_wheel 0.0');
});

test('typing W in the terminal does not drive', async ({ page }) => {
  await openPad(page);
  const input = page.getByLabel('Terminal command');
  await input.click();
  await page.keyboard.down('KeyW');
  await expect(input).toHaveValue('w');
  await frames(page, 10);
  await expect(page.locator('.pad-readout')).toHaveText('left_wheel 0.0 · right_wheel 0.0');
  await page.keyboard.up('KeyW');
});

test('dragging the joystick drives, and it springs back when let go', async ({ page }) => {
  await openPad(page);
  const box = (await page.locator('.pad .stick').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y, { steps: 4 }); // straight up: full forward
  await expect(page.locator('.pad-readout')).toHaveText('left_wheel 10.0 · right_wheel 10.0');
  await page.mouse.up();
  await expect(page.locator('.pad-readout')).toHaveText('left_wheel 0.0 · right_wheel 0.0');
});

test('manual control is off while the program runs, and back after Stop', async ({ page }) => {
  await openPad(page);
  await pythonReady(page);
  await page.locator('.editor-group [data-action="run"]').click();
  await expect(page.locator('.terminal-panel')).toContainText('driving', { timeout: 30_000 });
  await expect(page.locator('.pad')).toHaveClass(/driven/);
  await expect(page.locator('.pad-note')).toBeVisible();
  await page.locator('#viewport').click();
  await page.keyboard.down('KeyW');
  await frames(page, 10);
  await expect(page.locator('.pad-readout')).toHaveText('left_wheel 0.0 · right_wheel 0.0');
  await page.keyboard.up('KeyW');
  await page.locator('.editor-group [data-action="stop"]').click();
  await expect(page.locator('.pad')).not.toHaveClass(/driven/);
  await page.locator('#viewport').click();
  await page.keyboard.down('KeyW');
  await expect(page.locator('.pad-readout')).toHaveText('left_wheel 10.0 · right_wheel 10.0');
  await page.keyboard.up('KeyW');
});
