import type {
  AirKind,
  BehaviorId,
  FormId,
  GroundKind,
  InflectionId,
  SourceId,
  StatusId,
  TriggerId,
} from './types';

/**
 * Every glyph in the game, as data. The numbers here are the numbers in
 * GAME_DESIGN.md §2; the golden tests hold the two in step.
 *
 * `simulated` marks what Vertical Slice 0 can actually resolve. Unsimulated
 * glyphs can still be placed and priced in the editor — they are shown as
 * sealed — so the design's full cost model is exercised from day one.
 */

export interface SourceDef {
  readonly id: SourceId;
  readonly name: string;
  readonly mana: number;
  readonly instability: number;
  /** Added to the Form's potency. */
  readonly potency: number;
  readonly bane: StatusId | null;
  readonly boon: StatusId | null;
  readonly imprint: GroundKind | AirKind;
  /** Word used in generated names ("Rime Shard"). */
  readonly root: string;
  /** Word used in generated descriptions ("a shard of frost"). */
  readonly noun: string;
  readonly lost: boolean;
  readonly simulated: boolean;
  readonly law: string;
}

export interface FormDef {
  readonly id: FormId;
  readonly name: string;
  readonly ap: number;
  readonly mana: number;
  readonly instability: number;
  readonly potency: number;
  /** Tiles: range for placed and thrown Forms, length/depth/travel for self-origin Forms. */
  readonly reach: number;
  /** Rounds; 0 for instant. */
  readonly duration: number;
  readonly cooldown: number;
  /** Displacement the Form itself causes. */
  readonly push: number;
  readonly origin: 'thrown' | 'self_line' | 'placed' | 'personal';
  readonly noun: string;
  readonly simulated: boolean;
}

export interface GlyphCostDef<Id extends string> {
  readonly id: Id;
  readonly name: string;
  readonly mana: number;
  readonly instability: number;
  readonly simulated: boolean;
  readonly summary: string;
}

export interface BehaviorDef extends GlyphCostDef<BehaviorId> {
  readonly epithet: string;
  readonly motif: string;
  readonly cooldown: number;
}

export interface TriggerDef extends GlyphCostDef<TriggerId> {
  readonly motif: string;
}

export interface InflectionDef extends GlyphCostDef<InflectionId> {
  readonly cooldown: number;
  /** AP change on the primary clause. */
  readonly ap: number;
  /** Only meaningful on the primary clause (it is about how *you* cast). */
  readonly primaryOnly: boolean;
}

// -------------------------------------------------------------------- sources

export const SOURCES: Readonly<Record<SourceId, SourceDef>> = {
  fire: { id: 'fire', name: 'Fire', mana: 1, instability: 1, potency: 1, bane: 'burning', boon: null, imprint: 'flames', root: 'Ember', noun: 'flame', lost: false, simulated: true, law: 'Ignites oil, ink and overgrowth. Evaporates puddles into steam. Thaws Frozen.' },
  frost: { id: 'frost', name: 'Frost', mana: 0, instability: 0, potency: 0, bane: 'chill', boon: null, imprint: 'ice', root: 'Rime', noun: 'frost', lost: false, simulated: true, law: 'A Wet target reaches Frozen instantly. Freezes puddles and everyone standing in them.' },
  lightning: { id: 'lightning', name: 'Lightning', mana: 1, instability: 1, potency: 2, bane: 'shocked', boon: null, imprint: 'charged', root: 'Storm', noun: 'lightning', lost: false, simulated: true, law: 'Deals +2 to Wet targets. Chains and conducts through Wet units, puddles and metal.' },
  stone: { id: 'stone', name: 'Stone', mana: 0, instability: 0, potency: 1, bane: 'staggered', boon: null, imprint: 'rubble', root: 'Flint', noun: 'stone', lost: false, simulated: true, law: 'Shatters Frozen targets for double damage. Stone shields and walls ground lightning.' },
  wind: { id: 'wind', name: 'Wind', mana: 0, instability: 0, potency: -2, bane: null, boon: null, imprint: 'gust', root: 'Gale', noun: 'wind', lost: false, simulated: true, law: 'Every hit pushes at least 1 tile. Moves air-layer effects 2 tiles. Fans Burning into adjacent units.' },
  water: { id: 'water', name: 'Water', mana: 0, instability: 0, potency: -3, bane: 'wet', boon: null, imprint: 'puddle', root: 'Brine', noun: 'water', lost: false, simulated: true, law: 'Extinguishes flames and Burning. The universal setup Source.' },
  life: { id: 'life', name: 'Life', mana: 1, instability: 0, potency: 0, bane: 'rooted', boon: 'mending', imprint: 'overgrowth', root: 'Thorn', noun: 'life', lost: true, simulated: false, law: 'Deals no damage. Heals allies by its potency. Cleanses Rot and blight.' },
  decay: { id: 'decay', name: 'Decay', mana: 1, instability: 1, potency: -2, bane: 'rot', boon: null, imprint: 'blight', root: 'Blight', noun: 'decay', lost: true, simulated: false, law: 'Rot blocks healing. Erodes cover and shields. Burning blight releases a miasma burst.' },
  light: { id: 'light', name: 'Light', mana: 1, instability: 1, potency: 0, bane: 'exposed', boon: null, imprint: 'consecrated', root: 'Dawn', noun: 'light', lost: true, simulated: false, law: 'Dispels darkness and Shrouded. Beams refract through ice and glass.' },
  shadow: { id: 'shadow', name: 'Shadow', mana: 1, instability: 1, potency: 0, bane: 'blinded', boon: 'shrouded', imprint: 'darkness', root: 'Dusk', noun: 'shadow', lost: true, simulated: false, law: 'Shadow damage ignores cover and bypasses shields.' },
  gravity: { id: 'gravity', name: 'Gravity', mana: 2, instability: 2, potency: -2, bane: 'lifted', boon: null, imprint: 'well', root: 'Anchor', noun: 'gravity', lost: true, simulated: false, law: 'Its displacement can pull as well as push. Falls deal damage.' },
  time: { id: 'time', name: 'Time', mana: 2, instability: 3, potency: -3, bane: 'slowed', boon: 'hastened', imprint: 'stasis', root: 'Hour', noun: 'time', lost: true, simulated: false, law: 'Delays enemy intents. Freezes durations and delayed effects.' },
};

// ---------------------------------------------------------------------- forms

export const FORMS: Readonly<Record<FormId, FormDef>> = {
  projectile: { id: 'projectile', name: 'Projectile', ap: 1, mana: 2, instability: 1, potency: 6, reach: 6, duration: 0, cooldown: 0, push: 0, origin: 'thrown', noun: 'Bolt', simulated: true },
  beam: { id: 'beam', name: 'Beam', ap: 2, mana: 4, instability: 2, potency: 5, reach: 5, duration: 0, cooldown: 0, push: 0, origin: 'self_line', noun: 'Lance', simulated: true },
  cone: { id: 'cone', name: 'Cone', ap: 1, mana: 3, instability: 1, potency: 4, reach: 3, duration: 0, cooldown: 0, push: 0, origin: 'self_line', noun: 'Breath', simulated: true },
  wave: { id: 'wave', name: 'Wave', ap: 2, mana: 4, instability: 2, potency: 3, reach: 4, duration: 0, cooldown: 1, push: 1, origin: 'self_line', noun: 'Surge', simulated: true },
  wall: { id: 'wall', name: 'Wall', ap: 1, mana: 3, instability: 1, potency: 3, reach: 4, duration: 2, cooldown: 1, push: 0, origin: 'placed', noun: 'Rampart', simulated: true },
  zone: { id: 'zone', name: 'Zone', ap: 2, mana: 4, instability: 2, potency: 3, reach: 5, duration: 2, cooldown: 1, push: 0, origin: 'placed', noun: 'Field', simulated: true },
  trap: { id: 'trap', name: 'Trap', ap: 1, mana: 2, instability: 1, potency: 8, reach: 3, duration: 3, cooldown: 0, push: 0, origin: 'placed', noun: 'Snare', simulated: true },
  shield: { id: 'shield', name: 'Shield', ap: 1, mana: 3, instability: 1, potency: 8, reach: 1, duration: 2, cooldown: 1, push: 0, origin: 'personal', noun: 'Aegis', simulated: false },
  enchantment: { id: 'enchantment', name: 'Enchantment', ap: 1, mana: 2, instability: 0, potency: 4, reach: 0, duration: 0, cooldown: 1, push: 0, origin: 'personal', noun: 'Edge', simulated: false },
  summon: { id: 'summon', name: 'Summon', ap: 3, mana: 6, instability: 3, potency: 3, reach: 3, duration: 3, cooldown: 3, push: 0, origin: 'placed', noun: 'Familiar', simulated: false },
};

/** Where a Source's flavour renames a Form ("Rime Shard", not "Rime Bolt"). */
export const FORM_NOUN_OVERRIDES: Partial<Record<SourceId, Partial<Record<FormId, string>>>> = {
  frost: { projectile: 'Shard', wall: 'Bulwark' },
  lightning: { projectile: 'Bolt', zone: 'Tempest' },
  stone: { projectile: 'Slug', zone: 'Quarry' },
  water: { zone: 'Pool', projectile: 'Spout' },
  wind: { projectile: 'Dart', wall: 'Screen' },
};

// ------------------------------------------------------------------ behaviors

export const BEHAVIORS: Readonly<Record<BehaviorId, BehaviorDef>> = {
  bounce: { id: 'bounce', name: 'Bounce', mana: 1, instability: 1, cooldown: 0, epithet: 'Ricocheting', motif: 'Ricochets', simulated: true, summary: 'Reflects off walls and obstacles up to 2 times.' },
  pierce: { id: 'pierce', name: 'Pierce', mana: 2, instability: 1, cooldown: 0, epithet: 'Piercing', motif: 'Piercing', simulated: true, summary: 'Continues through up to 2 units.' },
  split: { id: 'split', name: 'Split', mana: 2, instability: 2, cooldown: 0, epithet: 'Splintering', motif: 'Splinters', simulated: true, summary: 'At impact or end of travel, becomes 3 copies spread ±45° at half potency and reach 3.' },
  chain: { id: 'chain', name: 'Chain', mana: 3, instability: 2, cooldown: 1, epithet: 'Leaping', motif: 'Arcs', simulated: true, summary: 'Jumps to 2 more units within 3 tiles, each link dealing 75% of the last.' },
  orbit: { id: 'orbit', name: 'Orbit', mana: 2, instability: 1, cooldown: 0, epithet: 'Circling', motif: 'Orbits', simulated: false, summary: 'Circles its anchor at radius 1 for 2 rounds.' },
  home: { id: 'home', name: 'Home', mana: 2, instability: 1, cooldown: 0, epithet: 'Seeking', motif: 'the Hunt', simulated: true, summary: 'Steers toward the nearest enemy each tile; −1 potency.' },
  linger: { id: 'linger', name: 'Linger', mana: 2, instability: 1, cooldown: 0, epithet: 'Lingering', motif: 'Embers', simulated: true, summary: 'Leaves a single-tile zone of its Source on each tile it affected, for 2 rounds.' },
  expand: { id: 'expand', name: 'Expand', mana: 3, instability: 2, cooldown: 1, epithet: 'Swelling', motif: 'Swelling', simulated: false, summary: 'Area grows by 1 each round, to a maximum of +2.' },
  return: { id: 'return', name: 'Return', mana: 1, instability: 1, cooldown: 0, epithet: 'Returning', motif: 'Return', simulated: false, summary: 'Travels back to the caster after finishing, affecting units on the way.' },
};

// ------------------------------------------------------------------- triggers

export const TRIGGERS: Readonly<Record<TriggerId, TriggerDef>> = {
  on_cast: { id: 'on_cast', name: 'On Cast', mana: 0, instability: 0, motif: 'Invocation', simulated: false, summary: 'When the primary clause begins, from the caster.' },
  on_impact: { id: 'on_impact', name: 'On Impact', mana: 0, instability: 1, motif: 'Echoes', simulated: true, summary: 'When the primary first affects a unit or obstacle.' },
  on_movement: { id: 'on_movement', name: 'On Movement', mana: 1, instability: 1, motif: 'Pursuit', simulated: false, summary: 'When a unit affected by the primary moves (once per round).' },
  on_taking_damage: { id: 'on_taking_damage', name: 'On Taking Damage', mana: 1, instability: 1, motif: 'Retort', simulated: false, summary: 'When a unit protected or afflicted by the primary takes damage (once per round).' },
  on_death: { id: 'on_death', name: 'On Death', mana: 0, instability: 0, motif: 'Last Rites', simulated: true, summary: 'When a unit this spell damaged dies that round.' },
  after_delay: { id: 'after_delay', name: 'After Delay', mana: -1, instability: 0, motif: 'Reckoning', simulated: true, summary: 'N rounds after the primary takes effect.' },
};

// ---------------------------------------------------------------- inflections

export const INFLECTIONS: Readonly<Record<InflectionId, InflectionDef>> = {
  far: { id: 'far', name: 'Far', mana: 1, instability: 0, cooldown: 0, ap: 0, primaryOnly: false, simulated: true, summary: '+2 reach.' },
  wide: { id: 'wide', name: 'Wide', mana: 2, instability: 1, cooldown: 0, ap: 0, primaryOnly: false, simulated: true, summary: '+1 area radius, width or length.' },
  enduring: { id: 'enduring', name: 'Enduring', mana: 1, instability: 0, cooldown: 0, ap: 0, primaryOnly: false, simulated: true, summary: '+1 round duration.' },
  potent: { id: 'potent', name: 'Potent', mana: 2, instability: 2, cooldown: 0, ap: 0, primaryOnly: false, simulated: true, summary: '+3 potency.' },
  forceful: { id: 'forceful', name: 'Forceful', mana: 1, instability: 1, cooldown: 0, ap: 0, primaryOnly: false, simulated: true, summary: '+1 displacement.' },
  gentle: { id: 'gentle', name: 'Gentle', mana: 0, instability: -1, cooldown: 0, ap: 0, primaryOnly: false, simulated: true, summary: 'Potency 0; half mana. Statuses, terrain and displacement still apply.' },
  selective: { id: 'selective', name: 'Selective', mana: 1, instability: 0, cooldown: 0, ap: 0, primaryOnly: false, simulated: true, summary: 'Ignores you and your allies.' },
  imprint: { id: 'imprint', name: 'Imprint', mana: 1, instability: 1, cooldown: 0, ap: 0, primaryOnly: false, simulated: true, summary: "Leaves its Source's terrain on every tile it affects, for 2 rounds." },
  efficient: { id: 'efficient', name: 'Efficient', mana: -2, instability: 0, cooldown: 1, ap: 0, primaryOnly: false, simulated: true, summary: '−2 mana, +1 cooldown.' },
  swift: { id: 'swift', name: 'Swift', mana: 0, instability: 2, cooldown: 0, ap: -1, primaryOnly: true, simulated: false, summary: '−1 AP.' },
  deliberate: { id: 'deliberate', name: 'Deliberate', mana: -2, instability: -1, cooldown: 0, ap: 0, primaryOnly: true, simulated: false, summary: 'Resolves next Omen with +3 potency; can be interrupted.' },
  sustained: { id: 'sustained', name: 'Sustained', mana: 0, instability: 1, cooldown: 0, ap: 0, primaryOnly: true, simulated: false, summary: 'Lasts while you concentrate (1 AP per turn, max 4 rounds).' },
};

// -------------------------------------------------------------- compatibility

/** GAME_DESIGN.md §2.5. `inherent` means the Form already behaves this way. */
export type Compatibility = 'yes' | 'no' | 'inherent';

const Y: Compatibility = 'yes';
const N: Compatibility = 'no';
const I: Compatibility = 'inherent';

//                                              bounce pierce split chain orbit home linger expand return
const ROW = (...cells: Compatibility[]): Record<BehaviorId, Compatibility> => ({
  bounce: cells[0]!,
  pierce: cells[1]!,
  split: cells[2]!,
  chain: cells[3]!,
  orbit: cells[4]!,
  home: cells[5]!,
  linger: cells[6]!,
  expand: cells[7]!,
  return: cells[8]!,
});

export const COMPATIBILITY: Readonly<Record<FormId, Record<BehaviorId, Compatibility>>> = {
  projectile: ROW(Y, Y, Y, Y, Y, Y, Y, N, Y),
  beam: ROW(Y, I, Y, Y, N, N, Y, Y, N),
  cone: ROW(N, N, N, Y, N, N, Y, Y, N),
  wave: ROW(Y, Y, Y, N, N, Y, Y, Y, Y),
  wall: ROW(N, N, N, N, Y, N, I, Y, N),
  zone: ROW(N, N, Y, N, Y, Y, I, Y, N),
  trap: ROW(N, N, Y, Y, N, Y, Y, Y, N),
  shield: ROW(N, N, N, Y, Y, N, N, Y, N),
  enchantment: ROW(N, Y, Y, Y, N, N, Y, N, Y),
  summon: ROW(N, N, Y, N, Y, Y, Y, N, Y),
};

/**
 * Behavior×Form pairs the slice can resolve. A legal pair outside this set is
 * buildable but sealed, exactly like an unsimulated glyph.
 */
export const SIMULATED_PAIRS: Readonly<Partial<Record<FormId, readonly BehaviorId[]>>> = {
  projectile: ['bounce', 'pierce', 'split', 'chain', 'home', 'linger'],
  beam: ['bounce', 'split', 'chain', 'linger'],
  cone: ['chain', 'linger'],
  wave: ['split', 'linger'],
  zone: ['split'],
  trap: ['split', 'chain', 'linger'],
};

export function compatibilityReason(form: FormId, behavior: BehaviorId): string {
  const f = FORMS[form].name;
  const b = BEHAVIORS[behavior].name;
  switch (COMPATIBILITY[form][behavior]) {
    case 'inherent':
      return `A ${f} already does this — ${b} adds nothing.`;
    case 'no':
      return `${b} needs something that travels or persists in a way a ${f} does not.`;
    case 'yes':
      return '';
  }
}

// -------------------------------------------------------------------- player

/** Baseline Apostate stats (GAME_DESIGN.md §2.8). */
export const APOSTATE = {
  maxHp: 30,
  ap: 3,
  mana: 16,
  manaRegen: 4,
  composure: 10,
  fluxDecay: 5,
  steady: 3,
  strideTiles: 3,
  basicStrike: 2,
} as const;

export const LIMITS = {
  behaviorsPerClause: 2,
  inflectionsPerClause: 3,
  linkedClauses: 3,
  linkDepth: 2,
  generationLimit: 3,
  queueCeiling: 64,
  paradoxPerPoint: 0.1,
  paradoxCap: 0.8,
} as const;
