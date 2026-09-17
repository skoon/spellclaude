import type { EntityId, SpellId } from '../core/ids';
import type { Coord } from '../grid/coords';
import { makePhysique, type Brain, type Physique, type Resources } from '../entities/components';
import type { World } from '../entities/world';
import { EMBER_BOLT, KINETIC_SLUG, SLAG_SPIT } from './spells.demo';

export interface EnemyArchetype {
  readonly label: string;
  readonly glyph: string;
  readonly health: number;
  readonly armor: number;
  readonly resources: Partial<Resources>;
  readonly physique: Physique;
  readonly spells: readonly SpellId[];
  readonly brain: Brain;
}

/** Ranged, fragile, wants distance. The archetype the player learns to rush. */
export const CINDER_CULTIST: EnemyArchetype = {
  label: 'Cinder Cultist',
  glyph: 'c',
  health: 18,
  armor: 0,
  resources: { apMax: 4, manaMax: 30, heatCapacity: 14, heatDecay: 5 },
  physique: makePhysique(8, ['flammable']),
  spells: [EMBER_BOLT.id],
  brain: { profile: 'skirmisher', preferredRange: 5, aggression: 0.6 },
};

/** Melee bruiser, heavy enough to resist knockback. */
export const SLAG_HOUND: EnemyArchetype = {
  label: 'Slag Hound',
  glyph: 'h',
  health: 26,
  armor: 2,
  resources: { apMax: 5, manaMax: 20, heatCapacity: 18, heatDecay: 6 },
  physique: makePhysique(18, ['heavy', 'grounded']),
  spells: [SLAG_SPIT.id],
  brain: { profile: 'brawler', preferredRange: 1, aggression: 0.9 },
};

/** Control unit: light, conductive, dangerous next to water. */
export const IRON_ADEPT: EnemyArchetype = {
  label: 'Iron Adept',
  glyph: 'a',
  health: 22,
  armor: 1,
  resources: { apMax: 4, manaMax: 36, heatCapacity: 20, heatDecay: 5 },
  physique: makePhysique(12, ['conductive', 'grounded']),
  spells: [KINETIC_SLUG.id],
  brain: { profile: 'controller', preferredRange: 4, aggression: 0.7 },
};

export const ENEMY_ARCHETYPES: readonly EnemyArchetype[] = [CINDER_CULTIST, SLAG_HOUND, IRON_ADEPT];

export function spawnEnemy(world: World, archetype: EnemyArchetype, coord: Coord): EntityId {
  return world.spawn({
    label: archetype.label,
    glyph: archetype.glyph,
    team: 'hostile',
    coord,
    health: { max: archetype.health, armor: archetype.armor },
    resources: archetype.resources,
    physique: archetype.physique,
    spells: archetype.spells,
    brain: archetype.brain,
  });
}
