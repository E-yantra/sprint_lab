import { expect, it } from 'vitest';
import { exerciseFiles } from '../../../src/exercise/files';
import { parseExercise } from '../../../src/exercise/manifest';
import { enc } from '../../helpers';

it('lists instructions, the starter, python modules, the scene, then other text files', () => {
  const parsed = parseExercise([
    '---', 'title: T', 'scene: scene.xml', 'files:', '  so101.xml: ../../robots/so101/so101.xml', '  assets/: ../../robots/so101/assets/',
    'python:', '  starter: main.py', '  files: [lib/helpers.py]', '---', '## Goal', '',
  ].join('\n'));
  const files = new Map([
    ['scene.xml', enc('<a/>')], ['so101.xml', enc('<b/>')], ['assets/base.stl', new Uint8Array(3)], ['assets/skin.png', new Uint8Array(3)],
    ['main.py', enc('')], ['lib/helpers.py', enc('')], ['notes.md', enc('')],
  ]);
  expect(exerciseFiles(parsed, files, true)).toEqual([
    { path: 'exercise.md', kind: 'instructions', readOnly: true },
    { path: 'main.py', kind: 'python', readOnly: false },
    { path: 'lib/helpers.py', kind: 'python', readOnly: true },
    { path: 'scene.xml', kind: 'text', readOnly: true },
    { path: 'notes.md', kind: 'text', readOnly: true },
    { path: 'so101.xml', kind: 'text', readOnly: true },
  ]);
});

it('lists just the scene for a dropped bare scene', () => {
  expect(exerciseFiles(parseExercise('---\ntitle: T\nscene: s.xml\n---\n'), new Map([['s.xml', enc('')]]), false))
    .toEqual([{ path: 's.xml', kind: 'text', readOnly: true }]);
});
