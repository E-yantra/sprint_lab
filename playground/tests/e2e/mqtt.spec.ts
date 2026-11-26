import { expect, test, type Page } from '@playwright/test';
import { openTidyBot, pythonReady, terminal, zip } from './helpers';

test.describe.configure({ timeout: 120_000 });

const input = (page: Page) => page.getByLabel('Terminal command');

async function type(page: Page, line: string) {
  await input(page).fill(line);
  await input(page).press('Enter');
}

test('the Task 0 broker check works in the terminal, next to ros2', async ({ page }) => {
  await openTidyBot(page);
  await type(page, 'mosquitto_pub -h localhost -t eyrc/pacbot/test -m "hello pacbot" -r');
  await type(page, 'mosquitto_sub -h localhost -t eyrc/pacbot/test -C 1');
  await expect(terminal(page)).toContainText('hello pacbot');
  await type(page, 'ros2 topic list');
  await expect(terminal(page)).toContainText('/joint_states');
  await type(page, 'mosquitto');
  await expect(terminal(page)).toContainText('mosquitto: command not found. Commands that work here:');
  await expect(terminal(page)).toContainText('mosquitto_sub -t <topic>');
});

test('a Python program\'s MQTT messages reach mosquitto_sub in the terminal', async ({ page }) => {
  await openTidyBot(page);
  await page.locator('#open-zip').setInputFiles(zip('mqtt-ex.zip', {
    'exercise.md': '---\ntitle: MQTT Exercise\nscene: scene.xml\npython:\n  starter: main.py\n---\n## Try\n',
    'scene.xml': '<mujoco><worldbody><geom type="plane" size="1 1 0.1"/></worldbody></mujoco>',
    'main.py': [
      'import time',
      'import paho.mqtt.client as mqtt',
      'c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="Controller")',
      'c.connect("localhost", 1883, 60)',
      'c.publish("demo/hello", "hi from python", retain=True)',
      'while True:',
      '    time.sleep(0.2)',
    ].join('\n'),
  }));
  await expect(page.locator('#title')).toHaveText('MQTT Exercise');
  await pythonReady(page);
  await page.locator('.editor-group [data-action="run"]').click();
  await expect(terminal(page)).toContainText("Connected to the browser's MQTT broker (asked for localhost:1883)", { timeout: 30_000 });
  await type(page, 'mosquitto_sub -t demo/hello -v -C 1');
  await expect(terminal(page)).toContainText('demo/hello hi from python');
  await page.locator('.editor-group [data-action="stop"]').click();
  await expect(terminal(page)).toContainText('■ main.py stopped');
});
