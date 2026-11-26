import { describe, expect, it } from 'vitest';
import { readWithProgress } from '../../../src/exercise/loader';

const chunked = (...chunks: number[]) => new Response(new ReadableStream({
  start(controller) {
    for (const n of chunks) controller.enqueue(new Uint8Array(n).fill(7));
    controller.close();
  },
}));

describe('readWithProgress', () => {
  it('reports the running byte count as chunks arrive and returns all bytes', async () => {
    const seen: number[] = [];
    const bytes = await readWithProgress(chunked(3, 5, 2), (n) => seen.push(n));
    expect(seen).toEqual([3, 8, 10]);
    expect(bytes.length).toBe(10);
    expect(bytes.every((b) => b === 7)).toBe(true);
  });

  it('works for a response without a body stream', async () => {
    const bytes = await readWithProgress(new Response(null), () => {});
    expect(bytes.length).toBe(0);
  });
});
