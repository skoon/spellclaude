import { spellId } from '../core/ids';
import {
  applyStatus as statusEffect,
  burst,
  damage,
  push,
  sequence,
} from '../spells/effects';
import type { SpellDefinition } from '../spells/nodes';

/**
 * Spells built out of the crafting language, not hand-written special cases.
 *
 * Each of these is exactly what a player would assemble in the Workshop: a
 * shape, an essence, some catalysts and an infusion. The engine has no code
 * path that knows any of their names.
 */

/**
 * 1. Bouncing frozen shard that detonates into a frost nova when it dies.
 *
 * Demonstrates: trajectory modifiers (bounce), `on_expire` triggers carrying a
 * nested area payload, and the Cryo chill -> freeze ramp feeding the Kinetic
 * shatter combo on a later turn.
 */
export const GLACIAL_RICOCHET: SpellDefinition = {
  id: spellId('glacial_ricochet'),
  name: 'Glacial Ricochet',
  description:
    'A shard of bound frost that ricochets off stone and bursts into a frost nova when its momentum finally fails.',
  shape: { kind: 'projectile' },
  element: { kind: 'cryo', potency: 1.1 },
  modifiers: [
    { kind: 'bounce', count: 2 },
    { kind: 'trigger', on: 'on_expire', effect: burst('cryo', 2, 14, 0.3) },
  ],
  infusions: [{ kind: 'long_barrel', magnitude: 1 }],
  sockets: 4,
};

/**
 * 2. Chain lightning that leaves every link burning.
 *
 * Demonstrates: entity-targeted chaining, an `on_hit` trigger applying a status
 * from a different element than the spell's own, and a declarative conditional
 * that pays out only when the victim is standing in water. The extra chain
 * *reach* through conductive surfaces is a world rule, not part of this spell.
 */
export const IGNITING_CHAIN_LIGHTNING: SpellDefinition = {
  id: spellId('igniting_chain_lightning'),
  name: 'Igniting Chain Lightning',
  description:
    'An arc that leaps between bodies, setting each alight, and bites far harder through standing water.',
  shape: { kind: 'chain_arc', chains: 4, chainRange: 4 },
  element: { kind: 'voltage', potency: 1 },
  modifiers: [
    { kind: 'trigger', on: 'on_hit', effect: statusEffect('burning', 3, 1) },
    {
      kind: 'conditional',
      predicate: { kind: 'target_on_surface', surface: 'water' },
      then: damage('voltage', 9),
      otherwise: null,
    },
  ],
  infusions: [{ kind: 'overcharge', magnitude: 0.5 }],
  sockets: 4,
};

/**
 * 3. Delayed void mine that drags everything inward, then implodes.
 *
 * Demonstrates: cross-turn deferred effects, forced movement, and the
 * separation between a shape's own payload (single-tile void damage) and the
 * area detonation bolted on via `on_expire`.
 */
export const COLLAPSING_VOID_MINE: SpellDefinition = {
  id: spellId('collapsing_void_mine'),
  name: 'Collapsing Void Mine',
  description:
    'A seed of hungry nothing. It arms, drags everything nearby into its throat, then folds shut.',
  shape: { kind: 'remote_mine', armDelay: 0, triggerRadius: 1 },
  element: { kind: 'void', potency: 1 },
  modifiers: [
    { kind: 'delay', rounds: 1 },
    { kind: 'gravity_pull', radius: 3, distance: 2 },
    { kind: 'trigger', on: 'on_expire', effect: burst('void', 2, 18, 0.2) },
  ],
  infusions: [{ kind: 'efficient', magnitude: 1 }],
  sockets: 5,
};

// --------------------------------------------------- supporting spell library

/** Cheap reliable opener; the knockback makes it a positioning tool. */
export const KINETIC_SLUG: SpellDefinition = {
  id: spellId('kinetic_slug'),
  name: 'Kinetic Slug',
  description: 'A dense slug of compressed force. Cheap, honest, and it moves people.',
  shape: { kind: 'projectile' },
  element: { kind: 'kinetic', potency: 1 },
  modifiers: [{ kind: 'trigger', on: 'on_hit', effect: push(2) }],
  infusions: [],
  sockets: 3,
};

/** The player's water-laying utility: sets up conduction and freezes. */
export const TIDAL_BURST: SpellDefinition = {
  id: spellId('tidal_burst'),
  name: 'Tidal Burst',
  description: 'Floods a patch of ground. Harmless alone; the setup for everything else.',
  shape: { kind: 'burst', radius: 1 },
  element: { kind: 'kinetic', potency: 0.5 },
  modifiers: [
    {
      kind: 'trigger',
      on: 'on_hit',
      effect: sequence({ kind: 'create_surface', surface: 'water', radius: 1, amount: 4, duration: 6 }),
    },
  ],
  infusions: [{ kind: 'efficient', magnitude: 1 }],
  sockets: 3,
};

export const EMBER_BOLT: SpellDefinition = {
  id: spellId('ember_bolt'),
  name: 'Ember Bolt',
  description: 'A guttering mote of flame. Standard issue for cinder-cultists.',
  shape: { kind: 'projectile' },
  element: { kind: 'pyro', potency: 0.8 },
  modifiers: [],
  infusions: [],
  sockets: 2,
};

export const SLAG_SPIT: SpellDefinition = {
  id: spellId('slag_spit'),
  name: 'Slag Spit',
  description: 'A gobbet of caustic sludge that leaves a lingering cloud.',
  shape: { kind: 'burst', radius: 1 },
  element: { kind: 'toxic', potency: 0.9 },
  modifiers: [],
  infusions: [{ kind: 'efficient', magnitude: 1 }],
  sockets: 2,
};

export const DEMO_SPELLS: readonly SpellDefinition[] = [
  GLACIAL_RICOCHET,
  IGNITING_CHAIN_LIGHTNING,
  COLLAPSING_VOID_MINE,
  KINETIC_SLUG,
  TIDAL_BURST,
  EMBER_BOLT,
  SLAG_SPIT,
];
