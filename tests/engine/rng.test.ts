import { describe, expect, it } from 'vitest';
import { hashSeed, nextFloat, nextInt, pickOne } from '../../src/engine/rng.ts';

describe('Mulberry32 deterministic PRNG', () => {
  it('produces identical sequence for the same seed', () => {
    let s1 = hashSeed('dafuwen-seed-2026');
    let s2 = hashSeed('dafuwen-seed-2026');
    const seq1: number[] = [];
    const seq2: number[] = [];

    for (let i = 0; i < 20; i += 1) {
      const r1 = nextFloat(s1);
      const r2 = nextFloat(s2);
      seq1.push(r1.value);
      seq2.push(r2.value);
      s1 = r1.nextState;
      s2 = r2.nextState;
    }

    expect(seq1).toEqual(seq2);
    expect(s1).toBe(s2);
  });

  it('diverges for different seeds and normalizes zero seed', () => {
    expect(hashSeed(0)).not.toBe(0);
    expect(nextFloat(hashSeed('alpha')).value).not.toBe(nextFloat(hashSeed('beta')).value);
  });

  it('stays strictly within [min, max] for nextInt and covers all dice faces', () => {
    let state = hashSeed(42);
    const seen = new Set<number>();

    for (let i = 0; i < 200; i += 1) {
      const { value, nextState } = nextInt(state, 1, 6);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(6);
      expect(Number.isInteger(value)).toBe(true);
      seen.add(value);
      state = nextState;
    }

    expect(seen.size).toBe(6);
  });

  it('handles empty array safely in pickOne', () => {
    const state = hashSeed('empty');
    const res = pickOne(state, []);
    expect(res.value).toBeUndefined();
    expect(res.nextState).toBe(state);
  });

  it('rejects non-finite or empty integer ranges in nextInt', () => {
    const state = hashSeed(1);
    expect(() => nextInt(state, 1.2, 1.8)).toThrow(RangeError);
    expect(() => nextInt(state, Number.NaN, 6)).toThrow(RangeError);
  });
});
