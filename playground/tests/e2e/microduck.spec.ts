import { expect, test, type Page } from '@playwright/test';

// The duck draws ~800k triangles: under software GL with many workers its sim can run at 1/30 of real time.
test.describe.configure({ timeout: 240_000 });

const open = async (page: Page) => {
  await page.goto('./?exercise=microduck/01-microduck');
  await expect(page.locator('#title')).toHaveText('Microduck', { timeout: 60_000 });
};
/** Let the page draw `n` frames, so a held key or button is seen by the pad. */
const frames = (page: Page, n: number) => page.evaluate((count) => new Promise<void>((done) => {
  const step = (left: number) => (left === 0 ? done() : requestAnimationFrame(() => step(left - 1)));
  step(count);
}), n);
const readout = (page: Page) => page.locator('.duck-pad .pad-readout');
const simTime = (page: Page) => page.evaluate(() => window.simLab!.session.current!.sim.time);
const trunkX = (page: Page) => page.evaluate(() => window.simLab!.session.current!.sim.getBodyPose('trunk_base').position[0]);

test('the Microduck opens standing, Start runs its policy, W walks it forward and A sits it', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await open(page);
  await expect(page.locator('.duck-pad')).toBeVisible();
  await expect(readout(page)).toContainText('Home');
  await page.keyboard.down('Enter');
  await frames(page, 3);
  await page.keyboard.up('Enter');
  await expect(readout(page)).toContainText('Policy on');
  const x0 = await trunkX(page);
  const t0 = await simTime(page);
  await page.keyboard.down('KeyW');
  await expect.poll(() => simTime(page), { timeout: 150_000 }).toBeGreaterThan(t0 + 2);
  await page.keyboard.up('KeyW');
  expect(await trunkX(page)).toBeGreaterThan(x0 + 0.1);
  await page.locator('.duck-pad [data-duck="A"]').hover();
  await page.mouse.down();
  await frames(page, 3);
  await page.mouse.up();
  await expect(readout(page)).toContainText('Sitting down');
  expect(errors).toEqual([]);
});

test('when the policy runtime cannot download, the duck still opens in home and the page says why', async ({ page }) => {
  await page.route('**/*ort-wasm-simd-threaded*.wasm', (route) => route.abort());
  await open(page);
  await expect(page.locator('#error')).toContainText('The policy runtime (onnxruntime-web) could not start');
  await expect(readout(page)).toContainText('Home');
  await page.keyboard.down('Enter');
  await frames(page, 3);
  await page.keyboard.up('Enter');
  await expect(readout(page)).toContainText('could not start');
});

test('the head camera shows in the corner inset', async ({ page }) => {
  await open(page);
  await expect(page.locator('.inset-frame')).toBeVisible();
  await expect(page.locator('select[data-inset] option:checked')).toHaveText('Inset: head_camera');
});

test('the head camera\'s inset shows the scene ahead, not the inside of its lens', async ({ page }) => {
  await open(page);
  await expect(page.locator('.inset-frame')).toBeVisible();
  // Draw one frame now and copy the inset out of the WebGL canvas before the browser clears it.
  const brightness = await page.evaluate(() => {
    const viewer = window.simLab!.viewer!;
    viewer.render();
    const gl = document.querySelector<HTMLCanvasElement>('canvas#viewport')!;
    const r = viewer.insetRect()!;
    const k = gl.width / gl.clientWidth;
    const copy = document.createElement('canvas');
    copy.width = Math.round(r.width * k);
    copy.height = Math.round(r.height * k);
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(gl, r.left * k, r.top * k, copy.width, copy.height, 0, 0, copy.width, copy.height);
    const px = ctx.getImageData(0, 0, copy.width, copy.height).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
    return sum / (px.length / 4);
  });
  expect(brightness).toBeGreaterThan(60);
});
