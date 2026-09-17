import { directionTowards, type Coord } from './coords';
import type { CoverKind } from './gridNode';
import type { Grid } from './grid';

export interface CoverResult {
  readonly kind: CoverKind;
  /** Multiplier applied to incoming damage. */
  readonly damageMultiplier: number;
  /** Flat accuracy penalty for the attacker. */
  readonly accuracyPenalty: number;
  /** The tile providing the protection, when there is one. */
  readonly source: Coord | null;
}

const NO_COVER: CoverResult = { kind: 'none', damageMultiplier: 1, accuracyPenalty: 0, source: null };

/**
 * Cover is directional: it comes from the tile the shot passes through on its
 * way in, not from anything merely adjacent to the defender. Height beats
 * cover — an attacker at least one elevation band above the defender degrades
 * cover by one step, which is the whole reason to climb.
 */
export function coverBetween(grid: Grid, attacker: Coord, defender: Coord): CoverResult {
  const incoming = directionTowards(defender, attacker);
  const shieldTile: Coord = { x: defender.x + incoming.dx, y: defender.y + incoming.dy };
  if (!grid.inBounds(shieldTile)) return NO_COVER;

  let kind = grid.coverAt(shieldTile);
  if (kind === 'none') return NO_COVER;

  const elevationAdvantage = grid.elevationAt(attacker) - grid.elevationAt(defender);
  if (elevationAdvantage >= 1) kind = kind === 'full' ? 'half' : 'none';
  if (kind === 'none') return NO_COVER;

  return kind === 'full'
    ? { kind: 'full', damageMultiplier: 0.5, accuracyPenalty: 4, source: shieldTile }
    : { kind: 'half', damageMultiplier: 0.75, accuracyPenalty: 2, source: shieldTile };
}
