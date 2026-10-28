import type { Glyph } from '../api/editor';
import { EMBER_BOLT, clause } from '../grammar/spells';
import type { Incantation } from '../grammar/types';
import type { Profile } from './types';

/**
 * Apprentice mode (GAME_DESIGN.md §8.4): the first expedition is the tutorial,
 * and complexity arrives as new slots, not as text boxes. What is revealed
 * lives in the profile, so it carries from run to run; finding a glyph always
 * reveals its own family.
 */

export type Feature = 'behaviors' | 'inflections' | 'links' | 'arena' | 'conditions';

export const FEATURES: readonly Feature[] = ['behaviors', 'inflections', 'links', 'arena', 'conditions'];

/** What the editor gains, in the words the player sees when it happens. */
export const FEATURE_TEXT: Readonly<Record<Feature, { readonly name: string; readonly text: string }>> = {
  behaviors: { name: 'Behaviors', text: 'Every clause has a Behavior slot now. A Behavior changes how a spell travels: Bounce skims it off walls.' },
  inflections: { name: 'Inflections', text: 'Inflections tune reach, size and power. The Folio now itemises every cost and notes where a spell could be better.' },
  links: { name: 'Linked clauses', text: 'A spell can carry a second clause that fires where the first one lands (On Impact), after a delay, or when something dies.' },
  arena: { name: 'The Testing Arena', text: 'Try any spell on the dummies, free, before you trust it in a fight.' },
  conditions: { name: 'Conditions', text: 'A linked clause can wait for a status or terrain, and consume it for power: your first if-then spell.' },
};

/** Owning a glyph of a family reveals the slots that hold it. */
const BY_FAMILY: Readonly<Partial<Record<Glyph['family'], Feature>>> = { behavior: 'behaviors', inflection: 'inflections', trigger: 'links' };

export function reveal(profile: Profile, features: readonly Feature[]): void {
  for (const f of features) if (!profile.revealed.includes(f)) profile.revealed.push(f);
}

export const revealForGlyphs = (profile: Profile, glyphs: readonly Glyph[]): void =>
  reveal(profile, glyphs.flatMap((g) => (BY_FAMILY[g.family] ? [BY_FAMILY[g.family]!] : [])));

/** What the editor shows: everything with Show full grammar on, otherwise what has been revealed. */
export const visibleFeatures = (profile: Profile): readonly Feature[] => (profile.fullGrammar ? FEATURES : profile.revealed);

/**
 * The first run's kit: Hearthwright's spells written with Source and Form
 * alone, and a single loose Water glyph — "you hold Ember Bolt and find a
 * Water glyph". The spells go by their generated names, so swapping Ember
 * Bolt's Fire for Water renames it too.
 */
export const TUTORIAL_KIT: { readonly spells: readonly Incantation[]; readonly loose: readonly Glyph[] } = {
  spells: [{ ...EMBER_BOLT, name: null }, { name: null, primary: clause('wall', 'stone'), links: [] }, { name: null, primary: clause('cone', 'stone'), links: [] }],
  loose: [{ family: 'source', id: 'water' }],
};

export const OPENING_LESSON =
  'Before you go down: one free revision. The first room is burning. Swap Ember Bolt’s Fire for the Water in your Satchel, and your bolt will put fire out.';

export const SCRIPTORIUM_LESSON =
  'A Scriptorium: rewrite anything. Try Far and Selective on your bolt — the notes under the costs explain what each one trades.';

export const ARENA_LESSON =
  'Linked clauses are open. Build one here and try it on the dummies first: the Testing Arena below is free. A Margin Note keeps only one glyph’s change, so keep the whole spell at the next Scriptorium.';
