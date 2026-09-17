import type { BehaviorId, Clause, Condition, FormId, InflectionId, Incantation, LinkedClause, SourceId, TriggerId } from './types';

/**
 * The ten example spells from GAME_DESIGN.md §6, as data.
 *
 * These are ordinary incantations — nothing in the engine knows them by name.
 * The golden tests assert that each prices exactly as the design document says,
 * which is what keeps the document and the code honest with each other.
 */

export const clause = (
  form: FormId,
  source: SourceId,
  behaviors: BehaviorId[] = [],
  inflections: InflectionId[] = [],
): Clause => ({ form, source, behaviors, inflections });

export const link = (
  trigger: TriggerId,
  body: Clause,
  options: { condition?: Condition; delay?: number; links?: LinkedClause[] } = {},
): LinkedClause => ({
  trigger,
  delay: options.delay ?? null,
  condition: options.condition ?? null,
  clause: body,
  links: options.links ?? [],
});

export interface DesignSpell {
  readonly key: string;
  readonly tier: 'beginner' | 'intermediate' | 'advanced';
  readonly incantation: Incantation;
  /** As printed in GAME_DESIGN.md §6. */
  readonly documented: { readonly ap: number; readonly mana: number; readonly instability: number; readonly cooldown: number };
}

export const EMBER_BOLT: Incantation = { name: 'Ember Bolt', primary: clause('projectile', 'fire'), links: [] };

export const BRINE_SURGE: Incantation = { name: 'Brine Surge', primary: clause('wave', 'water', [], ['imprint']), links: [] };

export const FLINT_RAMPART: Incantation = { name: 'Flint Rampart', primary: clause('wall', 'stone', [], ['enduring']), links: [] };

export const LEAPING_STORM_LANCE: Incantation = {
  name: 'Leaping Storm Lance',
  primary: clause('beam', 'lightning', ['chain']),
  links: [],
};

export const FLINT_AEGIS_OF_RETORT: Incantation = {
  name: 'Flint Aegis of Retort',
  primary: clause('shield', 'stone'),
  links: [link('on_taking_damage', clause('cone', 'stone', [], ['forceful']))],
};

export const SWELLING_BLIGHT_FIELD: Incantation = {
  name: 'Swelling Blight Field',
  primary: clause('zone', 'decay', ['expand'], ['sustained']),
  links: [],
};

export const HOUR_THIEF_EDGE: Incantation = {
  name: 'Hour-Thief Edge',
  primary: clause('enchantment', 'time'),
  links: [
    link('on_impact', clause('shield', 'time'), {
      condition: { kind: 'target_status', status: 'slowed', consume: true },
    }),
  ],
};

export const RIME_SHARD_OF_SPLINTERS: Incantation = {
  name: 'Rime Shard of Splinters',
  primary: clause('projectile', 'frost'),
  links: [
    link('on_impact', clause('zone', 'frost', [], ['gentle', 'imprint'])),
    link('on_impact', clause('projectile', 'frost', ['split', 'pierce']), {
      condition: { kind: 'target_status', status: 'frozen', consume: true },
    }),
  ],
};

export const ANCHOR_SNARE_OF_THE_LONG_FALL: Incantation = {
  name: 'Anchor Snare of the Long Fall',
  primary: clause('trap', 'gravity'),
  links: [link('after_delay', clause('wave', 'wind', [], ['forceful', 'selective']), { delay: 1 })],
};

export const THORNLIGHT_FAMILIAR: Incantation = {
  name: 'Thornlight Familiar',
  primary: clause('summon', 'life', ['home']),
  links: [link('on_death', clause('beam', 'light', ['bounce']))],
};

export const DESIGN_SPELLS: readonly DesignSpell[] = [
  { key: 'ember_bolt', tier: 'beginner', incantation: EMBER_BOLT, documented: { ap: 1, mana: 3, instability: 2, cooldown: 0 } },
  { key: 'brine_surge', tier: 'beginner', incantation: BRINE_SURGE, documented: { ap: 2, mana: 5, instability: 3, cooldown: 1 } },
  { key: 'flint_rampart', tier: 'beginner', incantation: FLINT_RAMPART, documented: { ap: 1, mana: 4, instability: 1, cooldown: 1 } },
  { key: 'leaping_storm_lance', tier: 'intermediate', incantation: LEAPING_STORM_LANCE, documented: { ap: 2, mana: 8, instability: 5, cooldown: 1 } },
  { key: 'flint_aegis_of_retort', tier: 'intermediate', incantation: FLINT_AEGIS_OF_RETORT, documented: { ap: 1, mana: 8, instability: 5, cooldown: 1 } },
  { key: 'swelling_blight_field', tier: 'intermediate', incantation: SWELLING_BLIGHT_FIELD, documented: { ap: 2, mana: 8, instability: 6, cooldown: 2 } },
  { key: 'hour_thief_edge', tier: 'intermediate', incantation: HOUR_THIEF_EDGE, documented: { ap: 1, mana: 7, instability: 9, cooldown: 1 } },
  { key: 'rime_shard_of_splinters', tier: 'advanced', incantation: RIME_SHARD_OF_SPLINTERS, documented: { ap: 1, mana: 8, instability: 11, cooldown: 1 } },
  { key: 'anchor_snare_of_the_long_fall', tier: 'advanced', incantation: ANCHOR_SNARE_OF_THE_LONG_FALL, documented: { ap: 1, mana: 9, instability: 7, cooldown: 1 } },
  { key: 'thornlight_familiar', tier: 'advanced', incantation: THORNLIGHT_FAMILIAR, documented: { ap: 3, mana: 15, instability: 9, cooldown: 3 } },
];

/** Spells whose every glyph the slice can resolve (GAME_DESIGN.md §9.1). */
export const SLICE_SPELLS: readonly Incantation[] = [EMBER_BOLT, BRINE_SURGE, FLINT_RAMPART, LEAPING_STORM_LANCE, RIME_SHARD_OF_SPLINTERS];
