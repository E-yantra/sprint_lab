import { expect, it } from 'vitest';
import { powerEvent } from '../../../../src/brains/microduck/power';

it('Start: limp -> home (ramp), home -> policy (fresh feedback), policy -> home (ramp, moves stopped)', () => {
  expect(powerEvent('limp', 'start', true)).toMatchObject({ mode: 'home', ramp: true, controller: null });
  expect(powerEvent('home', 'start', true)).toMatchObject({ mode: 'policy', ramp: false, controller: 'reset' });
  expect(powerEvent('policy', 'start', true)).toMatchObject({ mode: 'home', ramp: true, controller: 'stop_moves' });
});

it('Start held goes home from anywhere', () => {
  for (const mode of ['limp', 'home', 'policy', 'resting'] as const) expect(powerEvent(mode, 'home', true)).toMatchObject({ mode: 'home', ramp: true });
});

it('Select rest/shutdown: sits through the policy when it runs and can sit, else goes limp at once', () => {
  expect(powerEvent('policy', 'rest', true)).toMatchObject({ mode: 'resting', controller: 'shutdown_sit' });
  expect(powerEvent('policy', 'shutdown', false)).toMatchObject({ mode: 'limp', controller: 'forget' });
  expect(powerEvent('home', 'rest', true)).toMatchObject({ mode: 'limp', controller: 'forget' });
});
