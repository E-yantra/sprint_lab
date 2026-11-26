import { describe, expect, it } from 'vitest';
import { defaultCamera, hasWebGL } from '../../../src/render/viewer';

const fakeDoc = (context: unknown) =>
  ({ createElement: () => ({ getContext: () => context }) }) as unknown as Pick<Document, 'createElement'>;

describe('hasWebGL', () => {
  it('is false when the browser gives no WebGL context', () => {
    expect(hasWebGL(fakeDoc(null))).toBe(false);
  });

  it('is true when a context is available', () => {
    expect(hasWebGL(fakeDoc({}))).toBe(true);
  });

  it('is false when creating a context throws', () => {
    const doc = { createElement: () => ({ getContext: () => { throw new Error('blocked'); } }) };
    expect(hasWebGL(doc as unknown as Pick<Document, 'createElement'>)).toBe(false);
  });
});

describe('defaultCamera', () => {
  it('looks at the model centre from a distance proportional to its size', () => {
    const cam = defaultCamera([0.2, 0, 0.1], 0.6);
    expect(cam.target).toEqual([0.2, 0, 0.1]);
    const d = Math.hypot(...cam.position.map((p, i) => p - cam.target[i]));
    expect(d).toBeGreaterThan(0.6);
    expect(d).toBeLessThan(1.8);
    expect(cam.position[2]).toBeGreaterThan(cam.target[2]); // above, looking down
  });

  it('copes with a zero extent', () => {
    const cam = defaultCamera([0, 0, 0], 0);
    expect(cam.position.every(Number.isFinite)).toBe(true);
    expect(cam.position).not.toEqual(cam.target);
  });
});
