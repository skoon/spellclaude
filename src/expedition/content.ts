import type { Glyph } from '../api/editor';
import { BEHAVIORS, FORMS, INFLECTIONS, SOURCES, TRIGGERS } from '../grammar/catalog';
import { BRINE_SURGE, EMBER_BOLT, FLINT_RAMPART, clause } from '../grammar/spells';
import type { BehaviorId, FormId, InflectionId, Incantation, SourceId, TriggerId } from '../grammar/types';
import type { DisciplineId, NodeKind } from './types';

/**
 * Expedition content for the Drowned Archive (GAME_DESIGN.md §4.1–4.5, §9.1).
 * Everything here is data; the rules that use it live beside it.
 */

// ------------------------------------------------------------- disciplines

export interface Discipline {
  readonly id: DisciplineId;
  readonly name: string;
  readonly summary: string;
  /** Insight to unlock; 0 for the one every profile starts with. */
  readonly cost: number;
  readonly spells: readonly Incantation[];
  readonly loose: readonly Glyph[];
}

export const DISCIPLINES: Readonly<Record<DisciplineId, Discipline>> = {
  hearthwright: {
    id: 'hearthwright',
    name: 'Hearthwright',
    summary: 'Fire and Stone. Burn what you can reach, wall off what you cannot.',
    cost: 0,
    spells: [EMBER_BOLT, FLINT_RAMPART, { name: null, primary: clause('cone', 'stone'), links: [] }],
    loose: [
      { family: 'source', id: 'water' },
      { family: 'form', id: 'wave' },
      { family: 'inflection', id: 'far' },
    ],
  },
  tidebinder: {
    id: 'tidebinder',
    name: 'Tidebinder',
    summary: 'Water, Frost and Lightning. Wet them first; everything after hurts more.',
    cost: 10,
    spells: [BRINE_SURGE, { name: null, primary: clause('projectile', 'lightning'), links: [] }, { name: null, primary: clause('projectile', 'frost'), links: [] }],
    loose: [
      { family: 'behavior', id: 'chain' },
      { family: 'form', id: 'zone' },
      { family: 'inflection', id: 'gentle' },
    ],
  },
};

export const STARTING_HP = 30;
export const GRIMOIRE_SLOTS = 4;

// ------------------------------------------------------------- glyph pools

/** Only glyphs the slice simulates can drop; sealed ones exist in the editor but never in loot. */
export function droppableGlyphs(): Glyph[] {
  return [
    ...(Object.keys(SOURCES) as SourceId[]).filter((id) => SOURCES[id].simulated).map((id) => ({ family: 'source', id }) as const),
    ...(Object.keys(FORMS) as FormId[]).filter((id) => FORMS[id].simulated).map((id) => ({ family: 'form', id }) as const),
    ...(Object.keys(BEHAVIORS) as BehaviorId[]).filter((id) => BEHAVIORS[id].simulated).map((id) => ({ family: 'behavior', id }) as const),
    ...(Object.keys(TRIGGERS) as TriggerId[]).filter((id) => TRIGGERS[id].simulated).map((id) => ({ family: 'trigger', id }) as const),
    ...(Object.keys(INFLECTIONS) as InflectionId[]).filter((id) => INFLECTIONS[id].simulated).map((id) => ({ family: 'inflection', id }) as const),
  ];
}

/** Rare glyphs change what a spell *does*; common ones change where, how much, or how it looks. */
const RARE = new Set([
  'form:beam', 'form:zone', 'form:trap',
  'behavior:bounce', 'behavior:pierce', 'behavior:split', 'behavior:chain', 'behavior:home', 'behavior:linger',
  'trigger:on_impact', 'trigger:after_delay', 'trigger:on_death',
  'inflection:potent', 'inflection:forceful', 'inflection:selective',
]);

export const isRare = (g: Glyph): boolean => RARE.has(`${g.family}:${g.id}`);

/** The Drowned Archive's native glyphs (§4.3), three times as likely to drop here. Decay is sealed in the slice. */
const NATIVE = new Set(['source:water', 'source:lightning', 'behavior:chain', 'trigger:on_death']);
export const NATIVE_WEIGHT = 3;
export const isNative = (g: Glyph): boolean => NATIVE.has(`${g.family}:${g.id}`);

// ---------------------------------------------------------------- rewards

export interface NodeReward {
  readonly ink: readonly [number, number];
  readonly common: readonly [number, number];
  readonly rare: number;
}

/** §4.1: Skirmish 1–2 glyphs and 8–12 Ink; Elite a rare glyph and 20 Ink; Warden 30 Ink. */
export const REWARDS: Readonly<Partial<Record<NodeKind, NodeReward>>> = {
  skirmish: { ink: [8, 12], common: [1, 2], rare: 0 },
  elite: { ink: [20, 20], common: [1, 1], rare: 1 },
  warden: { ink: [30, 30], common: [0, 0], rare: 0 },
};

/** A Skirmish glyph has this chance of coming from the rare pool instead. */
export const SKIRMISH_RARE_CHANCE = 0.2;

export const SCRIPTORIUM_REST = 0.3;

// ------------------------------------------------- Merchant, Cache, style

/** §4.1 Merchant: two common glyphs, one rare, and a draught, each sold once. */
export const MERCHANT = { common: 12, rare: 25, draught: { heal: 8, price: 10 } } as const;

/** A Sealed Cache offers this many glyphs, the first of them rare; you keep one. */
export const CACHE_CHOICES = 3;

/** The style bounty: Ink on top of a fight's loot for playing it well. */
export const STYLE = {
  /** Per kill past the first in a single cast. */
  extraKill: 3,
  /** Per terrain reaction set off during your own actions, up to `reactionCap` Ink. */
  reaction: 2,
  reactionCap: 10,
  /** A fight won with as much HP as you brought in. */
  untouched: 5,
} as const;

// ------------------------------------------------------------- discoveries

export type DiscoveryEffect =
  | { readonly kind: 'glyph'; readonly glyph: Glyph }
  | { readonly kind: 'rare_glyph' }
  | { readonly kind: 'ink'; readonly amount: number }
  | { readonly kind: 'hp'; readonly amount: number }
  | { readonly kind: 'heal'; readonly fraction: number }
  | { readonly kind: 'record_reaction'; readonly key: string; readonly text: string };

export interface DiscoveryOption {
  readonly label: string;
  /** What it does, stated plainly before you choose. */
  readonly detail: string;
  readonly effects: readonly DiscoveryEffect[];
}

export interface DiscoveryEvent {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly options: readonly DiscoveryOption[];
}

/** §4.1: a Discovery always yields a glyph or a demonstration of an unrecorded law. */
export const DISCOVERIES: readonly DiscoveryEvent[] = [
  {
    id: 'drowned_carrel',
    title: 'A Drowned Carrel',
    text: 'A reading desk half under water. A folio floats face-down in the ink-dark pool, and a lamp wire trails into it.',
    options: [
      { label: 'Lift the folio out', detail: 'Gain a Water glyph.', effects: [{ kind: 'glyph', glyph: { family: 'source', id: 'water' } }] },
      {
        label: 'Touch the wire to the water',
        detail: 'Lose 4 HP. Record how lightning runs through standing water, and gain a Lightning glyph.',
        effects: [
          { kind: 'hp', amount: -4 },
          { kind: 'record_reaction', key: 'lightning:puddle:conduct', text: 'Lightning conducts through standing water.' },
          { kind: 'glyph', glyph: { family: 'source', id: 'lightning' } },
        ],
      },
    ],
  },
  {
    id: 'sealed_index',
    title: 'The Sealed Index',
    text: 'A card catalogue chained shut. Something inside is still sorting itself, drawer by drawer.',
    options: [
      { label: 'Force the chain', detail: 'Lose 6 HP. Gain a rare glyph.', effects: [{ kind: 'hp', amount: -6 }, { kind: 'rare_glyph' }] },
      { label: 'Scrape the ink from its labels', detail: 'Gain 15 Ink.', effects: [{ kind: 'ink', amount: 15 }] },
    ],
  },
  {
    id: 'unfinished_sentence',
    title: 'An Unfinished Sentence',
    text: 'On a lectern, a spell written by someone who stopped mid-clause. The last glyph is still wet.',
    options: [
      { label: 'Copy the last glyph', detail: 'Gain a Chain glyph.', effects: [{ kind: 'glyph', glyph: { family: 'behavior', id: 'chain' } }] },
      { label: 'Finish it for them', detail: 'Gain an On Death glyph.', effects: [{ kind: 'glyph', glyph: { family: 'trigger', id: 'on_death' } }] },
    ],
  },
  {
    id: 'still_water',
    title: 'Still Water',
    text: 'A flooded alcove so quiet the ceiling hangs in it upside down. The cold comes off it in waves.',
    options: [
      { label: 'Rest at the edge', detail: 'Recover 15% of your maximum HP.', effects: [{ kind: 'heal', fraction: 0.15 }] },
      {
        label: 'Breathe frost across it',
        detail: 'Record how frost locks water into ice, and gain a Frost glyph.',
        effects: [
          { kind: 'record_reaction', key: 'frost:puddle:freeze', text: 'Frost freezes standing water into ice.' },
          { kind: 'glyph', glyph: { family: 'source', id: 'frost' } },
        ],
      },
    ],
  },
];

// ------------------------------------------------------------ marginal notes

/** §4.6: what the Apostate scrawls after a death — the rule most worth knowing next time. */
export const MARGINAL_NOTES: Readonly<Record<string, string>> = {
  Inkling: 'Inklings charge the nearest body and burst into ink when they die. Ink burns — let them come, then light it.',
  'Tide Acolyte': 'Acolytes flood you first and Arc you second. Get dry, or get high: water is what makes their lightning hurt.',
  'Archivist Sentinel': "The Sentinel's ray targets a tile, not you. Push it and it will fire through its own acolytes.",
  'Bound Tome': "A Tome takes the Source you lean on most. Vary what you cast, or shock it while it's still channelling.",
  'Drowned Lexicon': 'The tide rises every other round. Stand high, and let its Index Beam find the water instead of you.',
};

export const GENERIC_NOTE = 'Every intent was on the board a turn early. Read the numbers before you spend your AP.';
