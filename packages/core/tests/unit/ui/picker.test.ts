// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { parseIndex, resolveExerciseId } from '../../../src/ui/picker';

const ENTRIES = [
  { id: '01-hello-arm', title: 'Hello SO-101' },
  { id: '02-cube-on-table', title: 'Cube on a Table' },
];

describe('parseIndex', () => {
  it('accepts a list of {id, title}', () => {
    expect(parseIndex(ENTRIES)).toEqual(ENTRIES);
  });

  it('rejects anything else', () => {
    expect(() => parseIndex({ id: 'x' })).toThrow(/index\.json/);
    expect(() => parseIndex([{ id: 1, title: 'x' }])).toThrow(/index\.json/);
  });
});

describe('resolveExerciseId', () => {
  it('defaults to the first exercise', () => {
    expect(resolveExerciseId('', ENTRIES)).toEqual({ id: '01-hello-arm' });
  });

  it('returns a listed id from ?exercise=', () => {
    expect(resolveExerciseId('?exercise=02-cube-on-table', ENTRIES)).toEqual({ id: '02-cube-on-table' });
  });

  it('accepts a theme/exercise id, and an old link by its folder name alone', () => {
    const themed = [...ENTRIES, { id: 'pacbot/2a-maze', title: 'PacBot 2A', theme: 'PacBot' }];
    expect(resolveExerciseId('?exercise=pacbot/2a-maze', themed)).toEqual({ id: 'pacbot/2a-maze' });
    expect(resolveExerciseId('?exercise=2a-maze', themed)).toEqual({ id: 'pacbot/2a-maze' });
    expect(parseIndex(themed)).toEqual(themed);
  });

  it.each(['../../etc/passwd', 'a/b', 'nope'])('rejects %s and lists what is available', (id) => {
    const result = resolveExerciseId(`?exercise=${encodeURIComponent(id)}`, ENTRIES);
    expect(result).toEqual({ error: expect.stringContaining('01-hello-arm, 02-cube-on-table') });
    expect((result as { error: string }).error).toContain('Unknown exercise');
  });

  it('reports an empty index', () => {
    expect(resolveExerciseId('', [])).toEqual({ error: expect.stringContaining('No exercises') });
  });
});
