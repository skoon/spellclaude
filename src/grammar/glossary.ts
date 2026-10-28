import { STATUS_NAMES, TERRAIN_NAMES } from './describe';
import type { StatusId, TerrainTag } from './types';

/**
 * Definitions for the words a generated description uses (GAME_DESIGN.md §8.4
 * "In-context help"). Statuses follow the §2.3 table; terrain says only what
 * the board rules actually do.
 */

export const STATUS_TEXT: Readonly<Record<StatusId, string>> = {
  burning: 'Takes 3 fire damage at the start of each of its turns. Lasts 2 rounds; water puts it out.',
  chill: 'A second Chill freezes it solid. Lasts 2 rounds; fire thaws it.',
  frozen: 'Skips its next turn, and its intent is cancelled. Stone hits it for double. Lasts 1 round.',
  shocked: 'Cannot Stride on its next turn, and any channel it holds breaks. Lasts 1 round.',
  staggered: 'The next push against it travels one tile further, and its collision damage doubles.',
  wet: 'Lightning deals +2 to it and chains further from it; frost freezes it at once; fire deals half. Lasts 2 rounds.',
  rooted: 'Cannot Stride. Lasts 1 round.',
  rot: 'Loses 1 HP per stack at the start of its turn, and cannot be healed.',
  exposed: 'Takes +2 from every hit and gains nothing from cover. Lasts 2 rounds.',
  blinded: 'Cannot target anything more than 2 tiles away. Lasts 1 round.',
  lifted: 'Floats: cannot Stride, ignores the ground, and is pushed twice as far. Falls at the end of its next turn.',
  slowed: 'Its intent is delayed a round, and hits harder when it comes. Lasts 1 round.',
  mending: 'Heals 3 at the start of its turn. Lasts 2 rounds.',
  shrouded: 'Cannot be targeted from more than 2 tiles away until it deals damage. Lasts 2 rounds.',
  hastened: '+1 AP on its next turn.',
};

export const TERRAIN_TEXT: Readonly<Partial<Record<TerrainTag, string>>> = {
  flames: 'Anyone who starts a turn in it takes 3 fire damage and begins Burning. Spreads to neighbouring ink, oil and overgrowth every round.',
  puddle: 'Makes whoever stands in it Wet, and carries lightning to everyone standing in the same water.',
  charged: 'Anyone who starts a turn on it takes 2 lightning damage and is Shocked.',
  ice: 'Stride onto it and you slide one tile further. Stone shatters it.',
  rubble: 'Ends a Stride that enters it.',
  oil: 'Flammable: fire turns it to flames, and so does a spark of lightning.',
  ink: 'Flammable: fire turns it to flames. Water washes it away.',
  grate: 'Metal: carries lightning.',
  smoke: 'Blocks line of sight.',
  steam: 'Blocks line of sight, makes whoever stands in it Wet, and carries lightning.',
  gust: 'Pushes whoever stands in it one tile along the lane every round.',
};

export interface GlossaryEntry {
  /** The word as it appears in descriptions and the log. */
  readonly term: string;
  readonly kind: 'status' | 'terrain';
  readonly text: string;
}

/** Every defined word, longest first so "charged ground" wins over "charged". */
export const GLOSSARY: readonly GlossaryEntry[] = [
  ...(Object.keys(STATUS_TEXT) as StatusId[]).map((id) => ({ term: STATUS_NAMES[id], kind: 'status' as const, text: STATUS_TEXT[id] })),
  ...(Object.keys(TERRAIN_TEXT) as TerrainTag[]).map((id) => ({ term: TERRAIN_NAMES[id], kind: 'terrain' as const, text: TERRAIN_TEXT[id]! })),
].sort((a, b) => b.term.length - a.term.length);
