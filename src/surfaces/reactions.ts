import type { ElementKind } from '../spells/elements';
import type { StatusId } from '../status/ids';
import type { SurfaceKind } from './surface';

export interface StatusApplication {
  readonly status: StatusId;
  readonly duration: number;
  readonly stacks: number;
}

export interface SurfaceReaction {
  /** What the tile becomes. `null` removes the surface entirely. */
  readonly becomes: SurfaceKind | null;
  readonly amount?: number;
  readonly duration?: number;
  /** Status applied to whoever is standing on the tile when it reacts. */
  readonly statusOnOccupant?: StatusApplication;
  /** Multiplier on damage delivered to the tile's occupant by the triggering hit. */
  readonly damageMultiplier?: number;
  /** Extra damage dealt to the occupant by the reaction itself (detonations). */
  readonly detonationPower?: number;
  /** Voltage running through a conductive surface floods the connected region. */
  readonly conducts?: boolean;
  readonly name: string;
}

type ReactionTable = Partial<Record<SurfaceKind, Partial<Record<ElementKind, SurfaceReaction>>>>;

/**
 * Surface x element interaction table.
 *
 * This is the whole "Noita chemistry" layer, in one readable place. Adding a
 * new element means adding a column here — no engine change, no new branches in
 * the resolution pipeline.
 */
const REACTIONS: ReactionTable = {
  water: {
    cryo: { becomes: 'ice', name: 'freeze', duration: 6, statusOnOccupant: { status: 'rooted', duration: 1, stacks: 1 } },
    pyro: { becomes: 'steam', name: 'evaporate', amount: 3, duration: 2 },
    voltage: { becomes: 'water', name: 'conduct', conducts: true, damageMultiplier: 1.5 },
  },
  oil: {
    pyro: { becomes: 'fire', name: 'ignite', amount: 4, duration: 5, damageMultiplier: 1.4 },
    voltage: { becomes: 'fire', name: 'spark_ignite', amount: 2, duration: 3 },
  },
  ice: {
    pyro: { becomes: 'water', name: 'melt', amount: 3, duration: 6 },
    kinetic: { becomes: null, name: 'shatter_ice' },
  },
  fire: {
    cryo: { becomes: null, name: 'extinguish' },
    toxic: { becomes: 'fire', name: 'accelerant', amount: 3, duration: 4, damageMultiplier: 1.2 },
  },
  toxic_cloud: {
    pyro: { becomes: 'fire', name: 'toxic_detonation', amount: 2, duration: 2, detonationPower: 12 },
    voltage: { becomes: 'fire', name: 'toxic_detonation', amount: 2, duration: 2, detonationPower: 8 },
  },
  steam: {
    voltage: { becomes: 'steam', name: 'conduct', conducts: true, damageMultiplier: 1.25 },
    cryo: { becomes: 'water', name: 'condense', amount: 2, duration: 5 },
  },
  smoke: {
    pyro: { becomes: null, name: 'burn_off' },
  },
  void_rift: {
    radiant: { becomes: null, name: 'purge_rift' },
  },
};

export function surfaceReaction(surface: SurfaceKind, element: ElementKind): SurfaceReaction | null {
  return REACTIONS[surface]?.[element] ?? null;
}

/** Status inflicted by simply standing on a surface. */
const STANDING: Partial<Record<SurfaceKind, StatusApplication>> = {
  water: { status: 'wet', duration: 3, stacks: 1 },
  oil: { status: 'oiled', duration: 4, stacks: 1 },
  fire: { status: 'burning', duration: 2, stacks: 1 },
  toxic_cloud: { status: 'poisoned', duration: 3, stacks: 1 },
  void_rift: { status: 'void_marked', duration: 2, stacks: 1 },
  steam: { status: 'wet', duration: 2, stacks: 1 },
  // Ice inflicts no status: its effect is on movement (sliding), handled in `execution/movement`.
};

export function standingStatusFor(surface: SurfaceKind): StatusApplication | null {
  return STANDING[surface] ?? null;
}
