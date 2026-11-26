import { describe, expect, it } from 'vitest';
import {
  bareSceneManifest, ExerciseError, parseExercise, validateNames,
} from '../../../src/exercise/manifest';
import { fromRadians, toRadians } from '../../../src/exercise/units';

const md = (front: string, body = '# Hi\n') => `---\n${front}\n---\n${body}`;

describe('parseExercise', () => {
  it('parses a full front matter and keeps the body', () => {
    const { manifest, body } = parseExercise(md(`title: Hello SO-101
scene: scene.xml
files:
  scene.xml: scene.xml
  assets/: ../../robots/so101/assets/
controls:
  units: deg
  hide: [gripper]
  labels: { shoulder_pan: "Base (pan)" }
initial: { shoulder_lift: -30 }
camera: { position: [0.6, 0.4, 0.5], target: [0, 0, 0.15] }`, '## Goal\nMove it.\n'));
    expect(manifest).toEqual({
      title: 'Hello SO-101',
      scene: 'scene.xml',
      files: { 'scene.xml': 'scene.xml', 'assets/': '../../robots/so101/assets/' },
      controls: { units: 'deg', hide: ['gripper'], labels: { shoulder_pan: 'Base (pan)' }, input: 'both' },
      initial: { shoulder_lift: -30 },
      camera: { position: [0.6, 0.4, 0.5], target: [0, 0, 0.15] },
    });
    expect(body).toBe('## Goal\nMove it.\n');
  });

  it('fills defaults when only title and scene are given', () => {
    const { manifest } = parseExercise(md('title: T\nscene: s.xml'));
    expect(manifest).toEqual(bareSceneManifest('s.xml', 'T'));
  });

  it('accepts CRLF line endings and a BOM', () => {
    const { manifest } = parseExercise('\uFEFF---\r\ntitle: T\r\nscene: s.xml\r\n---\r\nbody');
    expect(manifest.title).toBe('T');
  });

  it('rejects a file without front matter', () => {
    expect(() => parseExercise('# Just markdown')).toThrow(/must start with a --- front matter block/);
  });

  it('rejects unclosed front matter', () => {
    expect(() => parseExercise('---\ntitle: T\n')).toThrow(/not closed/);
  });

  it('reports YAML syntax errors with the file line number', () => {
    let err: ExerciseError | undefined;
    try {
      parseExercise('---\ntitle: T\nscene: [unclosed\n---\n');
    } catch (e) {
      err = e as ExerciseError;
    }
    expect(err).toBeInstanceOf(ExerciseError);
    expect(err!.line).toBeGreaterThanOrEqual(3);
    expect(err!.message).toMatch(/^line \d+: /);
  });

  it('reports an unknown key (a typo) with its line', () => {
    expect(() => parseExercise('---\ntitle: T\nscene: s.xml\nintial: {}\n---\n')).toThrow(
      'line 4: intial is not a known setting',
    );
  });

  it('requires title and scene', () => {
    expect(() => parseExercise(md('scene: s.xml'))).toThrow(/title is required/);
    expect(() => parseExercise(md('title: T'))).toThrow(/scene is required/);
  });

  it('rejects a scene path outside the exercise', () => {
    expect(() => parseExercise(md('title: T\nscene: ../x.xml'))).toThrow(/scene must be a relative file path/);
  });

  it('rejects bad units, non-numeric initial values and malformed camera vectors', () => {
    expect(() => parseExercise(md('title: T\nscene: s.xml\ncontrols: { units: degrees }'))).toThrow(
      /controls.units must be deg or rad/,
    );
    expect(() => parseExercise(md('title: T\nscene: s.xml\ninitial: { elbow: high }'))).toThrow(
      /initial.elbow must be a number/,
    );
    expect(() => parseExercise(md('title: T\nscene: s.xml\ncamera: { position: [1, 2], target: [0, 0, 0] }'))).toThrow(
      /camera.position must be a list of three numbers/,
    );
  });

  it('defaults controls.input to both sliders and boxes', () => {
    expect(parseExercise(md('title: T\nscene: s.xml')).manifest.controls.input).toBe('both');
  });

  it.each(['sliders', 'boxes', 'both'])('accepts controls.input: %s', (input) => {
    expect(parseExercise(md(`title: T\nscene: s.xml\ncontrols:\n  input: ${input}`)).manifest.controls.input).toBe(input);
  });

  it('rejects an unknown controls.input with its line', () => {
    expect(() => parseExercise('---\ntitle: T\nscene: s.xml\ncontrols:\n  input: box\n---\n')).toThrow(
      'line 5: controls.input must be sliders, boxes or both',
    );
  });

  it('keeps YAML 1.2 semantics: "no" stays a string', () => {
    const { manifest } = parseExercise(md('title: no\nscene: s.xml'));
    expect(manifest.title).toBe('no');
  });
});

describe('keyframe', () => {
  it('reads keyframe: as the name of a <key> to reset into', () => {
    const { manifest } = parseExercise('---\ntitle: T\nscene: s.xml\nkeyframe: STAND\n---\n');
    expect(manifest.keyframe).toBe('STAND');
  });

  it('refuses a keyframe that is not a name', () => {
    expect(() => parseExercise('---\ntitle: T\nscene: s.xml\nkeyframe: 3\n---\n'))
      .toThrow('line 4: keyframe must be the name of a <key> in the scene');
  });

  it('reports a keyframe the scene does not have, at its line', () => {
    const parsed = parseExercise('---\ntitle: T\nscene: s.xml\nkeyframe: STAND\n---\n');
    const errors = validateNames(parsed, { joints: [], actuators: [], keyframes: ['INIT', 'SIT'] });
    expect(errors.map((e) => e.message)).toEqual(['line 4: keyframe: "STAND" is not a keyframe in this scene (keyframes: INIT, SIT)']);
  });
});

describe('brain', () => {
  const DUCK = 'title: T\nscene: s.xml\nkeyframe: STAND\ncontrols:\n  pad: duck\nbrain:\n  type: microduck\n  policies:\n    walk: p/velstand.onnx\n    sitstand: p/alpha_sitstand.onnx';

  it('reads a microduck brain and its policy files', () => {
    const { manifest } = parseExercise(`---\n${DUCK}\n---\n`);
    expect(manifest.brain).toEqual({ type: 'microduck', policies: { walk: 'p/velstand.onnx', sitstand: 'p/alpha_sitstand.onnx' } });
    expect(manifest.controls.pad).toEqual({ kind: 'duck' });
  });

  it.each([
    [DUCK.replace('type: microduck', 'type: robodog'), 'line 8: brain.type must be microduck (the only brain so far)'],
    [DUCK.replace('    walk: p/velstand.onnx\n', ''), 'line 9: brain.policies needs a walk policy, e.g. walk: policies/velstand.onnx'],
    [DUCK.replace('sitstand:', 'dance:'), 'line 11: brain.policies.dance is not a microduck policy slot (slots: walk, stand, sitstand, ground_pick)'],
    [DUCK.replace('keyframe: STAND\n', ''), 'line 6: brain needs keyframe: naming the pose its policies call home (STAND for the Microduck)'],
    ['title: T\nscene: s.xml\ncontrols:\n  pad: duck', 'line 5: controls.pad duck needs a brain: of type microduck'],
  ])('refuses a broken brain setup (%#)', (front, message) => {
    expect(() => parseExercise(`---\n${front}\n---\n`)).toThrow(message);
  });
});

describe('validateNames', () => {
  const parsed = parseExercise(`---
title: T
scene: s.xml
controls:
  hide: [claw]
  labels:
    wrist: W
initial:
  elbow: 10
---
`);

  it('reports names that are not in the scene, with line numbers', () => {
    const messages = validateNames(parsed, { joints: ['shoulder'], actuators: ['shoulder'] }).map((e) => e.message);
    expect(messages).toEqual([
      'line 9: initial.elbow is not a joint in this scene (joints: shoulder)',
      'line 5: controls.hide: "claw" is not an actuator in this scene',
      'line 7: controls.labels.wrist is not an actuator in this scene',
    ]);
  });

  it('returns no errors when every name exists', () => {
    expect(validateNames(parsed, { joints: ['elbow'], actuators: ['claw', 'wrist'] })).toEqual([]);
  });
});

describe('units', () => {
  it('converts degrees and leaves radians alone', () => {
    expect(toRadians(180, 'deg')).toBeCloseTo(Math.PI);
    expect(fromRadians(Math.PI / 2, 'deg')).toBeCloseTo(90);
    expect(toRadians(1.5, 'rad')).toBe(1.5);
    expect(fromRadians(1.5, 'rad')).toBe(1.5);
  });
});

describe('ros: section', () => {
  const doc = (ros: string) => `---\ntitle: T\nscene: s.xml\nros:\n${ros}\n---\n`;

  it('reads trajectory and gripper controllers', () => {
    const { manifest } = parseExercise(doc('  controllers:\n    arm_controller: [a, b]\n    gripper_controller: { gripper: g }'));
    expect(manifest.ros).toEqual({
      controllers: {
        arm_controller: { kind: 'trajectory', joints: ['a', 'b'] },
        gripper_controller: { kind: 'gripper', joint: 'g' },
      },
    });
  });

  it('rejects other shapes with the line number', () => {
    expect(() => parseExercise(doc('  controllers:\n    arm: 5'))).toThrow(
      'line 6: ros.controllers.arm must be a list of joints (a trajectory controller) or { gripper: <joint> }',
    );
    expect(() => parseExercise(doc('  controllers:\n    my-arm: [a]'))).toThrow('ros.controllers.my-arm must be a valid ROS node name');
    expect(() => parseExercise(doc('  extra: 1'))).toThrow('ros.extra is not a known setting');
    expect(() => parseExercise(doc('  controllers:\n    simulator: [a]'))).toThrow(
      'line 6: ros.controllers.simulator is a name the simulator already uses (simulator, joint_state_broadcaster); pick another',
    );
    expect(() => parseExercise(doc('  controllers:\n    _hidden: [a]'))).toThrow('ros.controllers._hidden must not start with _');
  });

  it('checks controller joints against the scene', () => {
    const parsed = parseExercise(doc('  controllers:\n    arm_controller: [a, nope]\n    other: [a]\n    gripper_controller: { gripper: free }'));
    const errors = validateNames(parsed, { joints: ['a', 'free'], actuators: [], servoJoints: ['a'] }).map((e) => e.message);
    expect(errors).toEqual([
      'line 6: ros.controllers.arm_controller: "nope" is not a joint in this scene (joints: a, free)',
      'line 7: ros.controllers.other: joint "a" is already driven by arm_controller',
      'line 8: ros.controllers.gripper_controller: joint "free" has no position actuator to drive',
    ]);
  });
});

describe('python: section', () => {
  const doc = (py: string) => `---\ntitle: T\nscene: s.xml\npython:\n${py}\n---\n`;

  it('reads the starter file and extra files', () => {
    expect(parseExercise(doc('  starter: ./main.py\n  files: [lib/helpers.py]')).manifest.python)
      .toEqual({ starter: 'main.py', files: ['lib/helpers.py'] });
    expect(parseExercise(doc('  starter: main.py')).manifest.python).toEqual({ starter: 'main.py', files: [] });
  });

  it('rejects missing or non-.py files with the line number', () => {
    expect(() => parseExercise(doc('  files: [a.py]'))).toThrow('line 4: python.starter is required: the .py file opened in the editor');
    expect(() => parseExercise(doc('  starter: main.txt'))).toThrow('line 5: python.starter must be a .py file inside the exercise, e.g. main.py');
    expect(() => parseExercise(doc('  starter: ../main.py'))).toThrow('python.starter must be a .py file inside the exercise');
    expect(() => parseExercise(doc('  starter: main.py\n  files: [notes.md]'))).toThrow('line 6: python.files "notes.md" must be a .py file inside the exercise');
    expect(() => parseExercise(doc('  starter: main.py\n  other: 1'))).toThrow('python.other is not a known setting');
  });
});

describe('camera settings', () => {
  const camera = (yaml: string) => parseExercise(md(`title: T\nscene: s.xml\ncamera:\n${yaml}`)).manifest.camera;

  it('reads follow, view and inset next to the start position', () => {
    expect(camera('  position: [1, 2, 3]\n  target: [0, 0, 0]\n  follow: drone\n  view: overhead\n  inset: belly')).toEqual({
      position: [1, 2, 3], target: [0, 0, 0], follow: 'drone', view: 'overhead', inset: 'belly',
    });
  });

  it('lets position and target be left out together', () => {
    expect(camera('  follow: drone')).toEqual({ follow: 'drone' });
  });

  it('wants position and target together', () => {
    expect(() => camera('  position: [1, 2, 3]')).toThrow('line 5: camera.position needs camera.target too (both or neither)');
    expect(() => camera('  target: [1, 2, 3]')).toThrow('line 5: camera.target needs camera.position too (both or neither)');
  });

  it.each(['follow', 'view', 'inset'])('wants camera.%s to be a name', (key) => {
    expect(() => camera(`  ${key}: [a]`)).toThrow(`line 5: camera.${key} must be a name from the scene`);
  });
});

describe('validateNames for the camera', () => {
  const parsed = parseExercise(md('title: T\nscene: s.xml\ncamera:\n  follow: drone\n  view: top\n  inset: belly'));

  it('reports a follow body or a camera that is not in the scene', () => {
    const messages = validateNames(parsed, { joints: [], actuators: [], bodies: ['bot'], cameras: ['top'] }).map((e) => e.message);
    expect(messages).toEqual([
      'line 5: camera.follow: "drone" is not a body in this scene (bodies: bot)',
      'line 7: camera.inset: "belly" is not a camera in this scene (cameras: top)',
    ]);
  });

  it('accepts names that exist', () => {
    expect(validateNames(parsed, { joints: [], actuators: [], bodies: ['drone'], cameras: ['top', 'belly'] })).toEqual([]);
  });
});

describe('grid settings', () => {
  const grid = (yaml: string) => parseExercise(md(`title: T\nscene: s.xml\ngrid: ${yaml}`)).manifest.grid;

  it('is left out by default (the view keeps its usual floor grid)', () => {
    expect(parseExercise(md('title: T\nscene: s.xml')).manifest.grid).toBeUndefined();
  });

  it('reads a cell size and the corners it spans', () => {
    expect(grid('{ cell: 0.22, from: [-0.11, -0.11], to: [3.19, 3.19] }')).toEqual({ cell: 0.22, from: [-0.11, -0.11], to: [3.19, 3.19] });
  });

  it('can turn the grid off', () => {
    expect(grid('false')).toBe(false);
  });

  it('explains what is wrong', () => {
    expect(() => grid('true')).toThrow('line 4: grid must be false or { cell, from, to }');
    expect(() => grid('{ cell: 0, from: [0, 0], to: [1, 1] }')).toThrow('grid.cell must be a positive number');
    expect(() => grid('{ cell: 0.1, from: [0], to: [1, 1] }')).toThrow('grid.from must be a list of two numbers');
    expect(() => grid('{ cell: 0.1, from: [1, 0], to: [0, 1] }')).toThrow('grid.to must be above and to the right of grid.from');
    expect(() => grid('{ cell: 0.001, from: [0, 0], to: [10, 10] }')).toThrow('grid has more than 2000 lines a side; use a bigger cell');
    expect(() => grid('{ cell: 0.1, from: [0, 0], to: [1, 1], colour: red }')).toThrow('grid.colour is not a known setting');
  });
});

describe('pad settings', () => {
  const pad = (yaml: string) => parseExercise(md(`title: T\nscene: s.xml\ncontrols:\n  pad: ${yaml}`)).manifest.controls.pad;

  it('is left out by default (sliders only)', () => {
    expect(parseExercise(md('title: T\nscene: s.xml')).manifest.controls.pad).toBeUndefined();
  });

  it.each(['drive', 'omni', 'quad', 'car', 'joints'])('names a kind of pad: %s', (kind) => {
    expect(pad(kind)).toEqual({ kind });
  });

  it('takes a wheel speed for drive, omni and car pads', () => {
    expect(pad('{ type: drive, speed: 8 }')).toEqual({ kind: 'drive', speed: 8 });
    expect(pad('{ type: car, speed: 0.5 }')).toEqual({ kind: 'car', speed: 0.5 });
  });

  it('explains what is wrong', () => {
    expect(() => pad('boat')).toThrow('line 5: controls.pad must be drive, omni, quad, car, joints or duck');
    expect(() => pad('{ type: quad, speed: 3 }')).toThrow('controls.pad.speed only applies to drive, omni and car pads');
    expect(() => pad('{ type: drive, speed: -1 }')).toThrow('controls.pad.speed must be a positive number');
    expect(() => pad('{ speed: 2 }')).toThrow('controls.pad.type must be drive, omni, quad, car, joints or duck');
    expect(() => pad('{ type: drive, keys: wasd }')).toThrow('controls.pad.keys is not a known setting');
  });
});

describe('presentation', () => {
  it('names a presentation file, relative to the exercise', () => {
    const p = parseExercise(md('title: T\nscene: s.xml\npresentation: ../p/scene.json')).manifest;
    expect(p.presentation).toBe('../p/scene.json');
    expect(parseExercise(md('title: T\nscene: s.xml')).manifest.presentation).toBeUndefined();
  });

  it('must be a path', () => {
    expect(() => parseExercise(md('title: T\nscene: s.xml\npresentation: 3'))).toThrow('presentation must be a path to a presentation file');
  });
});
