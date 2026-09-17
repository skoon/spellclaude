/**
 * Seeded, serializable PRNG (mulberry32).
 *
 * Every stochastic decision in the simulation draws from one of these. There is
 * no `Math.random()` anywhere in `src/` — a run is fully reproducible from its
 * seed, which is what makes both roguelike seeds and exact-outcome tests work.
 */

export interface RngSnapshot {
  readonly state: number;
}

function hashString(s: string): number {
  // FNV-1a, 32-bit.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export class Rng {
  private state: number;

  constructor(seed: number | string) {
    this.state = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 0x9e3779b9;
  }

  /** Uniform in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [minInclusive, maxExclusive). */
  int(minInclusive: number, maxExclusive: number): number {
    if (maxExclusive <= minInclusive) return minInclusive;
    return minInclusive + Math.floor(this.next() * (maxExclusive - minInclusive));
  }

  /** Integer in [min, max], both inclusive — the usual dice shape. */
  range(min: number, max: number): number {
    return this.int(min, max + 1);
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick() on an empty array');
    return items[this.int(0, items.length)]!;
  }

  weighted<T>(entries: readonly { readonly item: T; readonly weight: number }[]): T {
    const total = entries.reduce((sum, e) => sum + Math.max(0, e.weight), 0);
    if (total <= 0) throw new Error('Rng.weighted() needs at least one positive weight');
    let roll = this.next() * total;
    for (const entry of entries) {
      roll -= Math.max(0, entry.weight);
      if (roll < 0) return entry.item;
    }
    return entries[entries.length - 1]!.item;
  }

  shuffled<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i + 1);
      const a = out[i]!;
      const b = out[j]!;
      out[i] = b;
      out[j] = a;
    }
    return out;
  }

  /**
   * Derive an independent named stream.
   *
   * Subsystems (backlash, AI tiebreaks, loot, map generation) each fork their
   * own stream so that adding a roll in one subsystem does not shift the
   * sequence every other subsystem sees. Without this, any balance tweak
   * invalidates every recorded seed.
   */
  fork(label: string): Rng {
    return new Rng((this.state ^ hashString(label)) >>> 0);
  }

  snapshot(): RngSnapshot {
    return { state: this.state };
  }

  restore(snapshot: RngSnapshot): void {
    this.state = snapshot.state >>> 0;
  }
}
