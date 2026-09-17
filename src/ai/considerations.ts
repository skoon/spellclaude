import type { EntityId } from '../core/ids';
import { chebyshev, type Coord } from '../grid/coords';
import { coverBetween } from '../grid/cover';
import { enemiesOf, healthFraction, nearestEntity } from '../entities/queries';
import type { SimContext } from '../sim/context';
import { surfaceTraits } from '../surfaces/surface';

/**
 * Utility considerations.
 *
 * Every one of these returns 0..1 so weights in `TUNING.ai.weights` are the
 * only thing that decides relative importance. That property is what makes the
 * AI tunable by a designer rather than by editing scoring code.
 */

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Diminishing returns: the first points of damage matter most. */
export const saturate = (value: number, halfPoint: number): number =>
  halfPoint <= 0 ? 0 : clamp01(value / (value + halfPoint));

/** 1 when this play kills something. Nothing else scores this high. */
export function lethalOpportunity(kills: number): number {
  return kills > 0 ? 1 : 0;
}

/**
 * Damage measured as a fraction of what the victims actually have left.
 *
 * Absolute damage is the wrong yardstick: 8 damage is a rounding error against
 * a boss and a near-kill against a cultist, and an AI that cannot tell those
 * apart will happily chip the wrong target all game.
 */
export function damageValue(ctx: SimContext, damage: number, victims: readonly EntityId[]): number {
  if (damage <= 0 || victims.length === 0) return 0;
  const pool = victims.reduce((sum, id) => sum + (ctx.world.healths.get(id)?.current ?? 0), 0);
  if (pool <= 0) return 1;
  return saturate(damage / pool, 0.4);
}

/** Low health pushes the unit toward caution. */
export function selfPreservation(ctx: SimContext, entity: EntityId): number {
  return 1 - healthFraction(ctx.world, entity);
}

/** How dangerous it is to stand on a tile. */
export function hazardAt(ctx: SimContext, at: Coord): number {
  const surface = ctx.grid.surfaceAt(at);
  if (!surface) return 0;
  return saturate(surfaceTraits(surface.kind).tickDamage, 5);
}

export function hazardAvoidance(ctx: SimContext, at: Coord): number {
  return 1 - hazardAt(ctx, at);
}

/**
 * Reward plays that use the board rather than raw numbers: pushing someone into
 * a fire, freezing a target already standing in water, shattering a frozen one.
 */
export function hazardExploitation(ctx: SimContext, victims: readonly EntityId[]): number {
  let best = 0;
  for (const victim of victims) {
    const position = ctx.world.positionOf(victim);
    if (!position) continue;

    let score = hazardAt(ctx, position);
    if (ctx.world.hasStatus(victim, 'frozen')) score = Math.max(score, 0.9);
    if (ctx.world.hasStatus(victim, 'wet')) score = Math.max(score, 0.6);
    if (ctx.world.hasStatus(victim, 'oiled')) score = Math.max(score, 0.7);

    // Standing next to a hazard is nearly as exploitable as standing in one,
    // because knockback can finish the job.
    for (const neighbor of ctx.grid.topology.neighbors(position)) {
      score = Math.max(score, hazardAt(ctx, neighbor) * 0.7);
    }
    best = Math.max(best, score);
  }
  return best;
}

/** Cover quality of a tile against the nearest threat. */
export function coverValue(ctx: SimContext, entity: EntityId, at: Coord): number {
  const threat = nearestEntity(ctx.world, at, enemiesOf(ctx.world, entity));
  if (threat === null) return 0.5;
  const threatPosition = ctx.world.positionOf(threat);
  if (!threatPosition) return 0.5;

  const cover = coverBetween(ctx.grid, threatPosition, at);
  return cover.kind === 'full' ? 1 : cover.kind === 'half' ? 0.6 : 0.1;
}

/**
 * 1 when the tile sits exactly at this unit's preferred engagement distance,
 * decaying smoothly with the drift away from it.
 *
 * The decay must never bottom out: a linear score that clamps to zero leaves a
 * unit standing far from the fight with *no gradient to follow*, so approaching
 * scores exactly as well as staying put and it never closes the distance. A
 * reciprocal keeps a real, if small, preference at any range.
 */
export function positioning(ctx: SimContext, entity: EntityId, at: Coord, preferredRange: number): number {
  const threat = nearestEntity(ctx.world, at, enemiesOf(ctx.world, entity));
  if (threat === null) return 0.5;
  const threatPosition = ctx.world.positionOf(threat);
  if (!threatPosition) return 0.5;

  const drift = Math.abs(chebyshev(at, threatPosition) - preferredRange);
  return 1 / (1 + drift / 3);
}

/** 1 means "this would hurt my own side badly". Scored as a penalty. */
export function friendlyFireRisk(friendlyDamage: number, referenceHealth = 30): number {
  return saturate(friendlyDamage, referenceHealth * 0.4);
}
