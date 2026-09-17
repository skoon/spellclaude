import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';

describe('Rng', () => {
  it('produces an identical sequence for the same seed', () => {
    const a = new Rng(1234);
    const b = new Rng(1234);
    const drawA = Array.from({ length: 20 }, () => a.next());
    const drawB = Array.from({ length: 20 }, () => b.next());
    expect(drawA).toEqual(drawB);
  });

  it('produces different sequences for different seeds', () => {
    const a = Array.from({ length: 10 }, ((rng) => () => rng.next())(new Rng('alpha')));
    const b = Array.from({ length: 10 }, ((rng) => () => rng.next())(new Rng('beta')));
    expect(a).not.toEqual(b);
  });

  it('accepts string seeds', () => {
    expect(Array.from({ length: 5 }, ((r) => () => r.next())(new Rng('run-7')))).toEqual(
      Array.from({ length: 5 }, ((r) => () => r.next())(new Rng('run-7'))),
    );
  });

  it('stays within bounds', () => {
    const rng = new Rng(99);
    for (let i = 0; i < 500; i++) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      expect(rng.int(3, 7)).toBeGreaterThanOrEqual(3);
      expect(rng.int(3, 7)).toBeLessThan(7);
      expect(rng.range(1, 6)).toBeGreaterThanOrEqual(1);
      expect(rng.range(1, 6)).toBeLessThanOrEqual(6);
    }
  });

  it('forks into streams that are independent of draws on the parent', () => {
    // This is the property that lets a balance change add a roll in one
    // subsystem without invalidating every recorded seed.
    const parent = new Rng('seed');
    const before = parent.fork('loot').next();

    const other = new Rng('seed');
    other.fork('backlash').next();
    other.fork('backlash').next();
    const after = other.fork('loot').next();

    expect(after).toBe(before);
  });

  it('forks differently per label', () => {
    const rng = new Rng('seed');
    expect(rng.fork('a').next()).not.toBe(rng.fork('b').next());
  });

  it('honours weights', () => {
    const rng = new Rng(7);
    const counts = { common: 0, rare: 0 };
    for (let i = 0; i < 2000; i++) {
      counts[rng.weighted([
        { item: 'common' as const, weight: 9 },
        { item: 'rare' as const, weight: 1 },
      ])] += 1;
    }
    expect(counts.common).toBeGreaterThan(counts.rare * 5);
    expect(counts.rare).toBeGreaterThan(0);
  });

  it('restores from a snapshot', () => {
    const rng = new Rng(42);
    rng.next();
    const snapshot = rng.snapshot();
    const expected = [rng.next(), rng.next(), rng.next()];
    rng.restore(snapshot);
    expect([rng.next(), rng.next(), rng.next()]).toEqual(expected);
  });

  it('shuffles without losing or duplicating elements', () => {
    const rng = new Rng('shuffle');
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const shuffled = rng.shuffled(input);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('throws rather than silently picking from nothing', () => {
    expect(() => new Rng(1).pick([])).toThrow();
    expect(() => new Rng(1).weighted([{ item: 'x', weight: 0 }])).toThrow();
  });
});
