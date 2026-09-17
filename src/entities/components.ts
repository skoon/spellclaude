import type { EntityId, SpellId } from '../core/ids';
import type { Coord } from '../grid/coords';
import type { ElementKind } from '../spells/elements';
import type { StatusId } from '../status/ids';

export type Team = 'player' | 'hostile' | 'neutral';

export interface Position {
  coord: Coord;
}

export interface Faction {
  team: Team;
}

export interface Name {
  label: string;
  /** Single character used by the ASCII harness. */
  glyph: string;
}

export interface Health {
  current: number;
  max: number;
  /** Flat reduction applied after multipliers, floored at 1 damage. */
  armor: number;
  resistances: Partial<Record<ElementKind, number>>;
}

export interface Resources {
  ap: number;
  apMax: number;
  mana: number;
  manaMax: number;
  /** Accumulated entropy. Crossing `heatCapacity` risks backlash. */
  heat: number;
  heatCapacity: number;
  /** Heat shed at the end of each of this entity's turns. */
  heatDecay: number;
}

export interface ActiveStatus {
  id: StatusId;
  stacks: number;
  /** Rounds remaining. `Infinity` for statuses removed only by interaction. */
  duration: number;
  potency: number;
  source: EntityId | null;
}

export interface Statuses {
  active: ActiveStatus[];
}

export interface Caster {
  knownSpells: SpellId[];
  cooldowns: Map<SpellId, number>;
}

export type PhysiqueFlag = 'flammable' | 'conductive' | 'ethereal' | 'grounded' | 'heavy';

export interface Physique {
  /** Drives knockback distance and collision impact damage. */
  mass: number;
  flags: Set<PhysiqueFlag>;
}

export interface Brain {
  profile: string;
  /** Preferred distance from the nearest enemy; drives the positioning score. */
  preferredRange: number;
  aggression: number;
}

export type TelegraphKind = 'spell' | 'move' | 'move_spell' | 'wait';

export interface Telegraph {
  kind: TelegraphKind;
  /** Round on which this will execute. */
  round: number;
  spell: SpellId | null;
  origin: Coord;
  /** Where the unit will stand before acting, for `move_spell`. */
  moveTo: Coord | null;
  target: Coord;
  /** Tiles the player should expect to be hit. Rendered as the warning overlay. */
  affectedTiles: Coord[];
  estimatedDamage: number;
  description: string;
}

export interface Intent {
  telegraph: Telegraph | null;
}

export function makeHealth(max: number, armor = 0, resistances: Partial<Record<ElementKind, number>> = {}): Health {
  return { current: max, max, armor, resistances };
}

export function makeResources(init: Partial<Resources> = {}): Resources {
  const apMax = init.apMax ?? 3;
  const manaMax = init.manaMax ?? 40;
  return {
    ap: init.ap ?? apMax,
    apMax,
    mana: init.mana ?? manaMax,
    manaMax,
    heat: init.heat ?? 0,
    heatCapacity: init.heatCapacity ?? 20,
    heatDecay: init.heatDecay ?? 4,
  };
}

export function makePhysique(mass = 10, flags: readonly PhysiqueFlag[] = []): Physique {
  return { mass, flags: new Set(flags) };
}
