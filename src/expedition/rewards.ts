import type { Glyph } from '../api/editor';
import { Rng } from '../core/rng';
import { NATIVE_WEIGHT, REWARDS, SKIRMISH_RARE_CHANCE, droppableGlyphs, isNative, isRare } from './content';
import type { MapNode } from './types';

/**
 * Loot (GAME_DESIGN.md §4.1): what a won fight pays. Drawn from the node's own
 * seed stream, so reloading a save cannot reroll it.
 */

export interface Loot {
  readonly ink: number;
  readonly glyphs: Glyph[];
}

const pool = (rare: boolean): { item: Glyph; weight: number }[] =>
  droppableGlyphs()
    .filter((g) => isRare(g) === rare)
    .map((item) => ({ item, weight: isNative(item) ? NATIVE_WEIGHT : 1 }));

export const drawGlyph = (rng: Rng, rare: boolean): Glyph => rng.weighted(pool(rare));

export function rollLoot(seed: string, node: MapNode): Loot {
  const reward = REWARDS[node.kind];
  if (!reward) throw new Error(`A ${node.kind} node pays no loot`);
  const rng = new Rng(`${seed}::loot:${node.id}`);
  const ink = rng.range(reward.ink[0], reward.ink[1]);
  const glyphs: Glyph[] = [];
  for (let i = 0; i < reward.rare; i++) glyphs.push(drawGlyph(rng, true));
  const commons = rng.range(reward.common[0], reward.common[1]);
  for (let i = 0; i < commons; i++) glyphs.push(drawGlyph(rng, node.kind === 'skirmish' && rng.chance(SKIRMISH_RARE_CHANCE)));
  return { ink, glyphs };
}
