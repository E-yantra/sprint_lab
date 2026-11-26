import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exerciseFiles } from '../../../src/exercise/files';
import { parseExercise } from '../../../src/exercise/manifest';
// @ts-expect-error plain .mjs build script without type declarations
import { writeExerciseIndex } from '../../../scripts/build-index.mjs';
// @ts-expect-error plain .mjs build script without type declarations
import { packFirmware } from '../../../scripts/pack-firmware.mjs';

const md = (front: string) => `---\ntitle: T\nscene: s.xml\n${front}\n---\n`;

describe('firmware: in exercise.md', () => {
  it('parses an Arduino sketch exercise', () => {
    const { manifest } = parseExercise(md('firmware:\n  board: spark\n  starter: main.ino\n  files: [robot.h, robot.cpp]\n  arena: arena.json'));
    expect(manifest.firmware).toEqual({ board: 'spark', starter: 'main.ino', files: ['robot.h', 'robot.cpp'], arena: 'arena.json' });
  });

  it.each([
    ['firmware:\n  board: esp32\n  starter: main.ino', /line 5: firmware.board must be one of: spark, uno/],
    ['firmware:\n  board: spark', /firmware.starter is required/],
    ['firmware:\n  board: spark\n  starter: main.py', /firmware.starter must be a sketch \(.ino\) or .cpp file/],
    ['firmware:\n  board: spark\n  starter: main.c', /firmware.starter must be a sketch \(.ino\) or .cpp file/],
    ['firmware:\n  board: spark\n  starter: ../main.ino', /firmware.starter must be a sketch \(.ino\) or .cpp file inside the exercise/],
    ['firmware:\n  board: spark\n  starter: main.ino\n  files: [x.txt]', /firmware.files "x.txt" must be a .cpp, .c or .h file/],
    ['firmware:\n  board: spark\n  starter: main.ino\n  arena: a.png', /firmware.arena must be a .json file/],
    ['firmware:\n  board: spark\n  starter: main.ino\n  speed: 2', /firmware.speed is not a known setting/],
    ['firmware:\n  board: uno\n  starter: main.ino\n  checks: blink', /firmware.checks must be one of: blink-api, blink-registers, masking/],
    ['firmware:\n  board: spark\n  starter: main.ino\n  submission: Task 1', /firmware.submission must be a task name such as task_1a/],
    ['firmware:\n  board: uno\n  starter: main.ino\n  submission: task_0', /firmware.submission is for Spark runs/],
    ['python:\n  starter: main.py\nfirmware:\n  board: spark\n  starter: main.ino', /cannot be used with python/],
  ])('reports %j', (front, error) => {
    expect(() => parseExercise(md(front))).toThrow(error);
  });

  it('lists the sketch (editable) and helper files (read-only) as C++ files', () => {
    const parsed = parseExercise(md('firmware:\n  board: spark\n  starter: main.ino\n  files: [robot.h]'));
    const files = new Map([['main.ino', new Uint8Array()], ['robot.h', new Uint8Array()], ['s.xml', new Uint8Array()]]);
    expect(exerciseFiles(parsed, files, true).slice(0, 3)).toEqual([
      { path: 'exercise.md', kind: 'instructions', readOnly: true },
      { path: 'main.ino', kind: 'cpp', readOnly: false },
      { path: 'robot.h', kind: 'cpp', readOnly: true },
    ]);
  });
});

describe('index.json for C exercises', () => {
  it('marks firmware exercises', () => {
    const pub = mkdtempSync(join(tmpdir(), 'simlab-'));
    mkdirSync(join(pub, 'exercises/bot/01-a'), { recursive: true });
    writeFileSync(join(pub, 'exercises/bot/theme.yaml'), 'title: Bot\n');
    writeFileSync(join(pub, 'exercises/bot/01-a/exercise.md'), md('firmware:\n  board: spark\n  starter: main.ino'));
    writeExerciseIndex(pub);
    expect(JSON.parse(readFileSync(join(pub, 'exercises/index.json'), 'utf8'))).toEqual([
      { id: 'bot/01-a', title: 'T', theme: 'Bot', firmware: true },
    ]);
  });

  it('packs the board runtime (emulator, Arduino core, libraries, build.json) under fw/', () => {
    const files = packFirmware(join(process.cwd(), 'firmware/spark'));
    expect(Object.keys(files)).toEqual(expect.arrayContaining([
      'fw/build.json', 'fw/src/net.c', 'fw/cores/Arduino.h', 'fw/cores/Print.cpp', 'fw/libraries/Wire/Wire.h', 'fw/libraries/ssd1306/Adafruit_SSD1306.cpp',
    ]));
    // eLSI-Sprint: teams drive the TLC1543 themselves, so the kit's line-sensor library is not installed.
    expect(Object.keys(files).some((p: string) => p.includes('TRSensors'))).toBe(false);
    expect(Object.keys(files).every((p: string) => /\.(c|h|cpp|hpp)$|build\.json$|\/license[^/]*\.txt$|\/NOTICE\.md$/.test(p))).toBe(true);
    // The libraries' licence notices travel with their sources (BSD: keep the notice and licence text).
    expect(Object.keys(files)).toEqual(expect.arrayContaining([
      'fw/libraries/ssd1306/license-Adafruit_SSD1306.txt', 'fw/libraries/ssd1306/license-Adafruit_GFX.txt', 'fw/libraries/ssd1306/NOTICE.md',
    ]));
    const build = JSON.parse(files['fw/build.json']) as { sources: string[] };
    expect(build.sources.every((s) => `fw/${s}` in files)).toBe(true);
  });
});
