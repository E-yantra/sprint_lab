import { expect, test } from '@playwright/test';
import { openTidyBot, zip } from './helpers';

test('moving a slider moves the joint', async ({ page }) => {
  await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
  await expect(page.locator('input[data-actuator]')).toHaveCount(6);
  await page.locator('input[data-actuator="shoulder_pan"]').evaluate((el: HTMLInputElement) => {
    el.value = '45';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect
    .poll(async () => parseFloat((await page.locator('[data-readout="shoulder_pan"]').textContent()) ?? 'NaN'))
    .toBeGreaterThan(40);
});

test('opens the second exercise from the URL', async ({ page }) => {
  await page.goto('./?exercise=lerobot-so101/02-helping-hand');
  await expect(page.locator('#title')).toHaveText('Helping Hand');
  await expect(page.locator('#exercise-list [data-id="lerobot-so101/02-helping-hand"]')).toHaveAttribute('aria-selected', 'true');
  await page.screenshot({ path: 'test-results/02-helping-hand.png' });
});

test('an unknown exercise id shows an error listing what exists', async ({ page }) => {
  await page.goto('./?exercise=nope');
  await expect(page.locator('#error')).toContainText('Unknown exercise "nope"');
  await expect(page.locator('#error')).toContainText('lerobot-so101/01-meet-your-tidy-bot');
});

test('a broken dropped scene shows the MuJoCo error and keeps the current exercise', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await page.locator('#open-zip').setInputFiles(
    zip('broken.zip', { 'broken/scene.xml': '<mujoco><worldbody><geom type="bogus"/></worldbody></mujoco>' }),
  );
  await expect(page.locator('#error')).toContainText("invalid keyword: 'bogus'");
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
});

test('a valid dropped scene loads with its own sliders', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await page.locator('#open-zip').setInputFiles(zip('door-scene.zip', {
    'scene.xml': `<mujoco><compiler angle="radian"/><worldbody><body>
      <joint name="hinge" type="hinge" range="-1 1"/><geom type="box" size="0.2 0.02 0.3"/>
    </body></worldbody><actuator><position name="door" joint="hinge" kp="5" ctrlrange="-1 1"/></actuator></mujoco>`,
  }));
  await expect(page.locator('#title')).toHaveText('door-scene');
  await expect(page.locator('input[data-actuator]')).toHaveCount(1);
  await expect(page.locator('input[data-actuator="door"]')).toBeVisible();
  await expect(page.locator('#exercise-list li.custom')).toHaveText('Custom: door-scene');
});

test('typing an angle in a box and pressing Enter moves the joint', async ({ page }) => {
  await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
  const box = page.locator('input[data-angle="shoulder_pan"]');
  await expect(box).toHaveValue('0.0');
  await box.fill('45');
  await box.press('Enter');
  await expect(box).toHaveValue('45.0');
  await expect(page.locator('input[data-actuator="shoulder_pan"]')).toHaveValue(/^45/);
  await expect
    .poll(async () => parseFloat((await page.locator('[data-readout="shoulder_pan"]').textContent()) ?? 'NaN'))
    .toBeGreaterThan(40);
  await page.screenshot({ path: 'test-results/angle-boxes.png' });
});

test('an exercise with input: boxes shows boxes and no sliders', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await page.locator('#open-zip').setInputFiles(zip('fk-quiz.zip', {
    'exercise.md': '---\ntitle: FK quiz\nscene: scene.xml\ncontrols:\n  input: boxes\n---\nType exact angles.\n',
    'scene.xml': `<mujoco><compiler angle="radian"/><worldbody><body>
      <joint name="hinge" type="hinge" range="-1 1"/><geom type="box" size="0.2 0.02 0.3"/>
    </body></worldbody><actuator><position name="door" joint="hinge" kp="5" ctrlrange="-1 1"/></actuator></mujoco>`,
  }));
  await expect(page.locator('#title')).toHaveText('FK quiz');
  await expect(page.locator('input[data-angle="door"]')).toBeVisible();
  await expect(page.locator('input[data-actuator]')).toHaveCount(0);
});

test('shows a loading card with download progress, then hides it', async ({ page }) => {
  // Slow the mesh downloads so the card is visible long enough to check.
  await page.route('**/*.stl.gz', async (route) => {
    await new Promise((r) => setTimeout(r, 400));
    await route.continue();
  });
  await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
  const card = page.locator('#loading');
  await expect(card).toContainText(/Setting up the arena…\s*\d+ of \d+ files · (\d+ KB|\d+\.\d MB)/);
  const total = /(\d+) of (\d+) files/.exec((await card.textContent())!)![2];
  expect(await card.locator('progress').getAttribute('max')).toBe(total);
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await expect(card).toBeHidden();
});

test('Reset returns the wrist roll to -90 degrees', async ({ page }) => {
  await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
  const wrist = page.locator('input[data-angle="wrist_roll"]');
  await expect(wrist).toHaveValue('-90.0');
  await wrist.fill('20');
  await wrist.press('Enter');
  await page.locator('#reset').click();
  await expect(wrist).toHaveValue('-90.0');
  await expect.poll(async () => parseFloat((await page.locator('[data-readout="wrist_roll"]').textContent()) ?? 'NaN')).toBeLessThan(-85);
});

test('switching exercise from the dropdown does not reload the page, and Back returns', async ({ page }) => {
  await openTidyBot(page);
  await page.evaluate(() => { (window as unknown as { stillHere: boolean }).stillHere = true; });
  await page.locator('#exercise-list [data-id="lerobot-so101/02-helping-hand"]').click();
  await expect(page.locator('#title')).toHaveText('Helping Hand');
  await expect(page).toHaveURL(/\?exercise=lerobot-so101\/02-helping-hand$/);
  expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);
  await page.goBack();
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await expect(page.locator('#exercise-list [data-id="lerobot-so101/01-meet-your-tidy-bot"]')).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);
});

test('a broken exercise picked from the dropdown keeps the current one running', async ({ page }) => {
  await page.route('**/exercises/lerobot-so101/02-helping-hand/exercise.md', (route) => route.fulfill({ body: '# no front matter' }));
  await openTidyBot(page);
  await page.locator('#exercise-list [data-id="lerobot-so101/02-helping-hand"]').click();
  await expect(page.locator('#error')).toContainText('front matter');
  await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
  await expect(page.locator('#exercise-list [data-id="lerobot-so101/01-meet-your-tidy-bot"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/\?exercise=lerobot-so101\/01-meet-your-tidy-bot$/);
});

test.describe('offline cache', () => {
  test.use({ serviceWorkers: 'allow' });

  test('after the first visit the simulator works offline, including switching exercise', async ({ page, context }) => {
    await page.goto('./?exercise=lerobot-so101/01-meet-your-tidy-bot');
    await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
    // Wait until the service worker has stored the engine and both exercises.
    await expect.poll(() => page.evaluate(async () => {
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        const need = ['vendor/mujoco/mujoco.wasm', 'exercises/lerobot-so101/02-helping-hand/exercise.md', 'robots/so101/assets/base_so101_v2.stl.gz'];
        const hits = await Promise.all(need.map((p) => cache.match(new URL(p, document.baseURI).href)));
        if (hits.every(Boolean)) return true;
      }
      return false;
    }), { timeout: 30_000 }).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('#title')).toHaveText('Meet Your Tidy-Bot');
    await expect(page.locator('input[data-actuator]')).toHaveCount(6);
    await page.locator('#exercise-list [data-id="lerobot-so101/02-helping-hand"]').click();
    await expect(page.locator('#title')).toHaveText('Helping Hand');
    await expect(page.locator('#error')).toBeHidden();
  });
});

test('the ROS graph answers ros2 commands and drives the arm', async ({ page }) => {
  await openTidyBot(page);
  const topics = await page.evaluate(() => window.simLab!.ros2!('ros2 topic list'));
  expect(topics.split('\n')).toEqual(expect.arrayContaining(['/joint_states', '/clock', '/arm_controller/joint_trajectory', '/rosout']));
  const echo = await page.evaluate(() => window.simLab!.ros2!('ros2 topic echo /joint_states --once'));
  expect(echo).toContain('- shoulder_pan');
  const out = await page.evaluate(() => window.simLab!.ros2!(
    'ros2 action send_goal /gripper_controller/gripper_cmd control_msgs/action/ParallelGripperCommand "{command: {name: [gripper], position: [1.2]}}"',
    15000,
  ));
  expect(out).toContain('Goal finished with status: SUCCEEDED');
  await expect.poll(async () => parseFloat((await page.locator('[data-readout="gripper"]').textContent()) ?? 'NaN')).toBeGreaterThan(60);
});

test('Reset aborts a running trajectory goal', async ({ page }) => {
  await openTidyBot(page);
  const pending = page.evaluate(() => window.simLab!.ros2!(
    'ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory '
    + '"{trajectory: {joint_names: [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll], '
    + 'points: [{positions: [1, 0, 0, 0, 0], time_from_start: {sec: 5}}]}}"',
    15000,
  ));
  const pan = page.locator('[data-readout="shoulder_pan"]');
  const before = await pan.textContent();
  await expect(pan).not.toHaveText(before ?? ''); // the arm is moving: the goal is running
  await page.locator('#reset').click();
  expect(await pending).toContain('Goal finished with status: ABORTED');
});

test('an old link naming the exercise folder alone still opens it', async ({ page }) => {
  await page.goto('./?exercise=02-helping-hand');
  await expect(page.locator('#title')).toHaveText('Helping Hand');
  await expect(page.locator('#exercise-list [data-id="lerobot-so101/02-helping-hand"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#exercise-list details.theme[data-theme="lerobot-so101"] > summary')).toContainText('LeRobot SO-101');
});

