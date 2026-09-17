/**
 * Surface layer primitives.
 *
 * Kept dependency-free so `grid` can hold a surface on every tile without
 * dragging in the reaction matrix, which sits above both.
 */

export type SurfaceKind =
  | 'water'
  | 'oil'
  | 'ice'
  | 'fire'
  | 'smoke'
  | 'steam'
  | 'toxic_cloud'
  | 'void_rift';

export interface SurfaceLayer {
  kind: SurfaceKind;
  /** Fuel / volume. Fire consumes it; water evaporates it. At <= 0 the layer is removed. */
  amount: number;
  /** Rounds remaining before the layer decays on its own. `Infinity` for permanent terrain. */
  duration: number;
}

export interface SurfaceTraits {
  readonly blocksLineOfSight: boolean;
  /** Damage applied to an entity standing in it at round start. */
  readonly tickDamage: number;
  /** Conducts voltage to every orthogonally connected tile of the same kind. */
  readonly conductive: boolean;
  /** Fire can spread into this surface. */
  readonly flammable: boolean;
  /** Amount lost per round from natural decay. */
  readonly decayPerRound: number;
}

export const SURFACE_TRAITS: Readonly<Record<SurfaceKind, SurfaceTraits>> = {
  water: { blocksLineOfSight: false, tickDamage: 0, conductive: true, flammable: false, decayPerRound: 0 },
  oil: { blocksLineOfSight: false, tickDamage: 0, conductive: false, flammable: true, decayPerRound: 0 },
  ice: { blocksLineOfSight: false, tickDamage: 0, conductive: false, flammable: false, decayPerRound: 0.5 },
  fire: { blocksLineOfSight: false, tickDamage: 5, conductive: false, flammable: true, decayPerRound: 1 },
  smoke: { blocksLineOfSight: true, tickDamage: 0, conductive: false, flammable: false, decayPerRound: 1 },
  steam: { blocksLineOfSight: true, tickDamage: 1, conductive: true, flammable: false, decayPerRound: 1.5 },
  toxic_cloud: { blocksLineOfSight: false, tickDamage: 3, conductive: false, flammable: true, decayPerRound: 1 },
  void_rift: { blocksLineOfSight: false, tickDamage: 4, conductive: false, flammable: false, decayPerRound: 1 },
};

export const surfaceTraits = (kind: SurfaceKind): SurfaceTraits => SURFACE_TRAITS[kind];

export function makeSurface(kind: SurfaceKind, amount: number, duration: number): SurfaceLayer {
  return { kind, amount, duration };
}
