import { describe, expect, it } from 'vitest';
import { LatestOnly } from '../../../src/ui/latest-only';

describe('LatestOnly', () => {
  it('treats only the most recently started load as current', () => {
    const guard = new LatestOnly();
    const slowDefaultExercise = guard.begin();
    const droppedZip = guard.begin();
    expect(guard.isCurrent(droppedZip)).toBe(true);
    // the slow download finishes last: it must not replace the drop
    expect(guard.isCurrent(slowDefaultExercise)).toBe(false);
  });
});
