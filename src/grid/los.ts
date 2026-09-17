import { coordEquals, lineTiles, type Coord } from './coords';
import type { Grid } from './grid';

export interface LineOfSightResult {
  readonly visible: boolean;
  /** First tile that stopped the line, when blocked. */
  readonly blockedAt: Coord | null;
  /** The traversed tiles up to and including the blocker. */
  readonly path: readonly Coord[];
}

export interface LineOfSightOptions {
  /** Treat units as opaque. Off by default: tactical LoS ignores bodies, projectiles do not. */
  readonly blockers?: ReadonlySet<string>;
  /** Ignore elevation occlusion (used by mines and zones that resolve locally). */
  readonly ignoreElevation?: boolean;
}

/**
 * Symmetric line of sight over the supercover line.
 *
 * Elevation rule: a tile occludes if it stands strictly higher than *both*
 * endpoints. Shooting from a rooftop over a low wall works; shooting through a
 * taller building does not. Endpoint tiles never occlude themselves.
 */
export function hasLineOfSight(
  grid: Grid,
  from: Coord,
  to: Coord,
  options: LineOfSightOptions = {},
): LineOfSightResult {
  const path = lineTiles(from, to);
  if (coordEquals(from, to)) return { visible: true, blockedAt: null, path };

  const fromElevation = grid.elevationAt(from);
  const toElevation = grid.elevationAt(to);
  const sightlineElevation = Math.max(fromElevation, toElevation);

  for (const tile of path) {
    if (coordEquals(tile, from) || coordEquals(tile, to)) continue;
    if (!grid.inBounds(tile)) return { visible: false, blockedAt: tile, path };
    if (grid.blocksLineOfSight(tile)) return { visible: false, blockedAt: tile, path };
    if (!options.ignoreElevation && grid.elevationAt(tile) > sightlineElevation) {
      return { visible: false, blockedAt: tile, path };
    }
    if (options.blockers?.has(`${tile.x},${tile.y}`)) {
      return { visible: false, blockedAt: tile, path };
    }
  }
  return { visible: true, blockedAt: null, path };
}

/** Every in-bounds tile within `radius` that the observer can actually see. */
export function visibleTiles(grid: Grid, from: Coord, radius: number): Coord[] {
  const out: Coord[] = [];
  for (const tile of grid.topology.disc(from, radius)) {
    if (!grid.inBounds(tile)) continue;
    if (hasLineOfSight(grid, from, tile).visible) out.push(tile);
  }
  return out;
}
