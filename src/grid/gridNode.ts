import type { Coord } from './coords';
import type { SurfaceLayer } from '../surfaces/surface';

export type TerrainKind = 'floor' | 'wall' | 'rubble' | 'foliage' | 'pit' | 'crate';

export type CoverKind = 'none' | 'half' | 'full';

export interface TerrainTraits {
  readonly blocksMove: boolean;
  readonly blocksLineOfSight: boolean;
  readonly cover: CoverKind;
  readonly flammable: boolean;
  /** `null` means indestructible. */
  readonly integrity: number | null;
  /** Terrain the tile becomes when its integrity reaches zero. */
  readonly destroyedInto: TerrainKind | null;
}

export const TERRAIN_TRAITS: Readonly<Record<TerrainKind, TerrainTraits>> = {
  floor: { blocksMove: false, blocksLineOfSight: false, cover: 'none', flammable: false, integrity: null, destroyedInto: null },
  wall: { blocksMove: true, blocksLineOfSight: true, cover: 'full', flammable: false, integrity: null, destroyedInto: null },
  rubble: { blocksMove: false, blocksLineOfSight: false, cover: 'half', flammable: false, integrity: null, destroyedInto: null },
  foliage: { blocksMove: false, blocksLineOfSight: true, cover: 'half', flammable: true, integrity: 8, destroyedInto: 'floor' },
  crate: { blocksMove: true, blocksLineOfSight: true, cover: 'full', flammable: true, integrity: 12, destroyedInto: 'rubble' },
  pit: { blocksMove: true, blocksLineOfSight: false, cover: 'none', flammable: false, integrity: null, destroyedInto: null },
};

export const terrainTraits = (kind: TerrainKind): TerrainTraits => TERRAIN_TRAITS[kind];

export interface GridNode {
  readonly coord: Coord;
  terrain: TerrainKind;
  /** Integer height band. Differences drive LoS, cover and movement legality. */
  elevation: number;
  /** Remaining integrity for destructible terrain; `null` when indestructible. */
  integrity: number | null;
  surface: SurfaceLayer | null;
}

export function makeNode(coord: Coord, terrain: TerrainKind = 'floor', elevation = 0): GridNode {
  return {
    coord,
    terrain,
    elevation,
    integrity: terrainTraits(terrain).integrity,
    surface: null,
  };
}
