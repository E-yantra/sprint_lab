import { describe, expect, it } from 'vitest';
import { normalizePath } from '../../../src/exercise/paths';

describe('normalizePath', () => {
  it.each([
    ['scene.xml', 'scene.xml'],
    ['./assets/a.stl', 'assets/a.stl'],
    ['assets//a.stl', 'assets/a.stl'],
    ['a/b/../c.xml', 'a/c.xml'],
    ['assets\\a.stl', 'assets/a.stl'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizePath(input)).toBe(expected);
  });

  it.each(['../x.xml', 'a/../../x.xml', '/etc/passwd', 'C:/x.xml', 'C:\\x.xml', '', '.'])(
    'rejects %s',
    (input) => {
      expect(normalizePath(input)).toBeNull();
    },
  );
});
