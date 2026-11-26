import { expect, it } from 'vitest';
import { filterError, topicError, topicMatches } from '../../../src/mqtt/topics';

it('matches filters the way paho and mosquitto do', () => {
  const cases: Array<[string, string, boolean]> = [
    ['foo/bar', 'foo/bar', true],
    ['foo/+', 'foo/bar', true],
    ['foo/+/baz', 'foo/bar/baz', true],
    ['foo/+/#', 'foo/bar/baz', true],
    ['A/B/+/#', 'A/B/B/C', true],
    ['#', 'foo/bar/baz', true],
    ['/#', '/foo/bar', true],
    ['foo/#', 'foo', true],
    ['+/+', '/finance', true],
    ['foo/bar', 'foo', false],
    ['foo/+', 'foo/bar/baz', false],
    ['foo/+/baz', 'foo/bar/bar', false],
    ['foo/+/#', 'fo2/bar/baz', false],
    ['#', '$SYS/bar', false],
    ['+/bar', '$SYS/bar', false],
    ['$SYS/#', '$SYS/bar', true],
    ['pacbot/sensors', 'pacbot/sensor', false],
  ];
  for (const [filter, topic, want] of cases) expect(topicMatches(filter, topic), `${filter} vs ${topic}`).toBe(want);
});

it('explains invalid topics and filters', () => {
  expect(topicError('pacbot/sensors')).toBeNull();
  expect(topicError('')).toMatch(/empty/);
  expect(topicError('a/+')).toMatch(/wildcards/);
  expect(topicError('a/#')).toMatch(/wildcards/);
  expect(topicError('a\0b')).toMatch(/NUL/);
  expect(topicError('x'.repeat(70000))).toMatch(/65535 bytes/);
  expect(filterError('a/+/b/#')).toBeNull();
  expect(filterError('#')).toBeNull();
  expect(filterError('')).toMatch(/empty/);
  expect(filterError('a/#/b')).toMatch(/# must be/);
  expect(filterError('a#')).toMatch(/# must be/);
  expect(filterError('a+/b')).toMatch(/\+ must be/);
});
