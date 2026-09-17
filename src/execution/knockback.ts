import type { EntityId } from '../core/ids';
import { TUNING } from '../content/tuning';
import { addCoord, chebyshev, directionTowards, type Coord, type Direction } from '../grid/coords';
import type { SimContext } from '../sim/context';
import { dealDamage } from './damage';
import { moveEntityTo } from './movement';

function massFactor(ctx: SimContext, entity: EntityId): number {
  const mass = ctx.world.physiques.get(entity)?.mass ?? TUNING.knockback.referenceMass;
  return mass / TUNING.knockback.referenceMass;
}

/**
 * Push an entity along a direction, resolving collisions tile by tile.
 *
 * Stopping short is never free: the momentum that did not get spent on distance
 * gets spent on impact. Slamming a light unit into a wall is a legitimate
 * damage source, and slamming it into another unit hurts both — which is what
 * makes Kinetic worth building around.
 */
export function applyKnockback(
  ctx: SimContext,
  entity: EntityId,
  direction: Direction,
  distance: number,
): number {
  if (distance <= 0 || !ctx.world.isAlive(entity)) return 0;
  const start = ctx.world.positionOf(entity);
  if (!start) return 0;

  let current = start;
  let travelled = 0;

  for (let step = 0; step < distance; step++) {
    const next = addCoord(current, direction);
    const remaining = distance - step;

    const blockedByBounds = !ctx.grid.inBounds(next);
    const blockedByTerrain = !blockedByBounds && ctx.grid.blocksMove(next);
    const blocker = blockedByBounds || blockedByTerrain ? null : ctx.world.entityAt(next);

    if (blockedByBounds || blockedByTerrain) {
      const impact = impactDamage(ctx, entity, remaining);
      ctx.emit({ kind: 'entity.collided', entity, into: 'terrain', impactDamage: impact });
      dealDamage(ctx, null, entity, impact, 'kinetic', ['impact', 'wall']);
      if (!blockedByBounds) {
        const destroyed = ctx.grid.damageTerrain(next, impact);
        ctx.emit({ kind: 'terrain.damaged', at: next, amount: impact });
        if (destroyed) ctx.emit({ kind: 'terrain.destroyed', at: next, into: destroyed });
      }
      break;
    }

    if (blocker !== null) {
      const impact = impactDamage(ctx, entity, remaining);
      const collateral = Math.round(impact * TUNING.knockback.collateralFraction);
      ctx.emit({ kind: 'entity.collided', entity, into: blocker, impactDamage: impact });
      dealDamage(ctx, null, entity, impact, 'kinetic', ['impact', 'body']);
      dealDamage(ctx, entity, blocker, collateral, 'kinetic', ['impact', 'collateral']);
      break;
    }

    if (!moveEntityTo(ctx, entity, next, 'knockback')) break;
    current = next;
    travelled++;
    if (!ctx.world.isAlive(entity)) break;
  }

  if (travelled > 0) {
    ctx.emit({ kind: 'entity.knockback', entity, from: start, to: current, distance: travelled });
  }
  return travelled;
}

function impactDamage(ctx: SimContext, entity: EntityId, remainingDistance: number): number {
  return Math.max(
    1,
    Math.round(remainingDistance * TUNING.knockback.impactDamagePerTile * massFactor(ctx, entity)),
  );
}

/** Push directly away from a point. */
export function pushFrom(ctx: SimContext, entity: EntityId, origin: Coord, distance: number): number {
  const position = ctx.world.positionOf(entity);
  if (!position) return 0;
  return applyKnockback(ctx, entity, directionTowards(origin, position), distance);
}

/**
 * Drag an entity toward a point, never past it.
 *
 * Gravity effects that overshoot the singularity read as a bug, so the pull is
 * clamped to the distance actually separating them.
 */
export function pullToward(ctx: SimContext, entity: EntityId, origin: Coord, distance: number): number {
  const position = ctx.world.positionOf(entity);
  if (!position) return 0;
  const separation = chebyshev(position, origin);
  const clamped = Math.min(distance, Math.max(0, separation - 1));
  if (clamped <= 0) return 0;

  const direction = directionTowards(position, origin);
  let moved = 0;
  for (let step = 0; step < clamped; step++) {
    const current = ctx.world.positionOf(entity);
    if (!current) break;
    const next = addCoord(current, direction);
    if (!ctx.grid.inBounds(next) || ctx.grid.blocksMove(next) || ctx.world.isOccupied(next)) break;
    if (!moveEntityTo(ctx, entity, next, 'pull')) break;
    moved++;
    if (!ctx.world.isAlive(entity)) break;
  }
  return moved;
}
