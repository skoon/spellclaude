import type { EntityId } from '../core/ids';
import { addCoord, coordEquals, type Coord, type Direction } from '../grid/coords';
import type { SimContext } from '../sim/context';
import type { MoveCause } from '../sim/events';
import { applyStatus } from '../status/apply';
import { standingStatusFor } from '../surfaces/reactions';

/**
 * The one place an entity's position changes.
 *
 * Every mover — walking, knockback, gravity pull, ice sliding — funnels through
 * here, so surface contact and `onMoved` hooks can never be skipped by adding a
 * new kind of movement.
 */
export function moveEntityTo(ctx: SimContext, entity: EntityId, to: Coord, cause: MoveCause): boolean {
  const from = ctx.world.positionOf(entity);
  if (!from || coordEquals(from, to)) return false;
  if (!ctx.grid.inBounds(to)) return false;

  ctx.world.placeAt(entity, to);
  ctx.emit({ kind: 'entity.moved', entity, from, to, cause });

  for (const status of [...ctx.world.statusList(entity)]) {
    ctx.statusRegistry.get(status.id)?.onMoved?.(ctx, status, entity, from, to);
  }

  applySurfaceContact(ctx, entity, to);
  return true;
}

/** Apply whatever the destination surface does to someone standing in it. */
export function applySurfaceContact(ctx: SimContext, entity: EntityId, at: Coord): void {
  const surface = ctx.grid.surfaceAt(at);
  if (!surface || !ctx.world.isAlive(entity)) return;
  const application = standingStatusFor(surface.kind);
  if (!application) return;
  applyStatus(ctx, entity, application.status, application.duration, { stacks: application.stacks });
}

/**
 * Walk a unit one tile at a time along a path.
 *
 * Stops early if something kills or roots the unit mid-path — stepping through
 * a fire you did not notice is supposed to be able to end your move.
 */
export function walkPath(ctx: SimContext, entity: EntityId, path: readonly Coord[]): number {
  let stepsTaken = 0;
  for (const step of path) {
    if (!ctx.world.isAlive(entity)) break;
    if (ctx.world.isOccupied(step)) break;
    if (!moveEntityTo(ctx, entity, step, 'walk')) break;
    stepsTaken++;

    const slide = slideDirection(ctx, entity);
    if (slide) slideUntilStopped(ctx, entity, slide);
  }
  return stepsTaken;
}

/** Ice keeps you going in the direction you were already travelling. */
function slideDirection(ctx: SimContext, entity: EntityId): Direction | null {
  const position = ctx.world.positionOf(entity);
  if (!position) return null;
  if (ctx.grid.surfaceAt(position)?.kind !== 'ice') return null;

  const history = ctx.bus.history();
  for (let i = history.length - 1; i >= 0; i--) {
    const event = history[i]!;
    if (event.kind === 'entity.moved' && event.entity === entity) {
      const dx = Math.sign(event.to.x - event.from.x);
      const dy = Math.sign(event.to.y - event.from.y);
      return dx === 0 && dy === 0 ? null : { dx, dy };
    }
  }
  return null;
}

function slideUntilStopped(ctx: SimContext, entity: EntityId, direction: Direction): void {
  // Bounded by grid size: an unbounded slide loop is a hang, not a feature.
  const maxSlide = Math.max(ctx.grid.width, ctx.grid.height);
  for (let i = 0; i < maxSlide; i++) {
    const position = ctx.world.positionOf(entity);
    if (!position || ctx.grid.surfaceAt(position)?.kind !== 'ice') return;
    const next = addCoord(position, direction);
    if (!ctx.grid.inBounds(next) || ctx.grid.blocksMove(next) || ctx.world.isOccupied(next)) return;
    if (!moveEntityTo(ctx, entity, next, 'slide')) return;
  }
}
