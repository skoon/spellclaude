import { err, ok, type Result } from '../core/result';
import type { EntityId, SpellId } from '../core/ids';
import { coordEquals, type Coord } from '../grid/coords';
import { findPath, reachableTiles } from '../grid/path';
import type { SimContext } from '../sim/context';
import type { CastRejection } from '../sim/events';
import { castSpell, type CastReport } from '../execution/pipeline';
import { walkPath } from '../execution/movement';
import { isIncapacitated } from '../status/apply';

export type ActionFailure =
  | 'incapacitated'
  | 'rooted'
  | 'no_path'
  | 'not_enough_ap'
  | { readonly cast: CastRejection };

/** Movement costs 1 AP per tile — AP is the mobility currency, mana is the throughput one. */
export const AP_PER_TILE = 1;

export interface MoveOption {
  readonly coord: Coord;
  /** AP this move would consume. */
  readonly cost: number;
}

/** Tiles this entity could still reach with the AP it has left, with their costs. */
export function movementOptionsWithCost(ctx: SimContext, entity: EntityId): MoveOption[] {
  const origin = ctx.world.positionOf(entity);
  const resources = ctx.world.resources.get(entity);
  if (!origin || !resources) return [];
  if (ctx.world.hasStatus(entity, 'rooted') || isIncapacitated(ctx, entity)) return [];

  const budget = Math.floor(resources.ap / AP_PER_TILE);
  const reachable = reachableTiles(ctx.grid, origin, budget, {
    isOccupied: (c) => !coordEquals(c, origin) && ctx.world.isOccupied(c),
  });
  return [...reachable.values()]
    .filter((tile) => !coordEquals(tile.coord, origin))
    .map((tile) => ({ coord: tile.coord, cost: tile.cost * AP_PER_TILE }));
}

export function movementOptions(ctx: SimContext, entity: EntityId): Coord[] {
  return movementOptionsWithCost(ctx, entity).map((option) => option.coord);
}

export function moveAction(ctx: SimContext, entity: EntityId, to: Coord): Result<number, ActionFailure> {
  if (isIncapacitated(ctx, entity)) return err<ActionFailure>('incapacitated');
  if (ctx.world.hasStatus(entity, 'rooted')) return err<ActionFailure>('rooted');

  const origin = ctx.world.positionOf(entity);
  const resources = ctx.world.resources.get(entity);
  if (!origin || !resources) return err<ActionFailure>('incapacitated');

  const budget = Math.floor(resources.ap / AP_PER_TILE);
  if (budget < 1) return err<ActionFailure>('not_enough_ap');

  const path = findPath(ctx.grid, origin, to, budget, {
    isOccupied: (c) => ctx.world.isOccupied(c),
  });
  if (path.length === 0) return err<ActionFailure>('no_path');

  const stepsTaken = walkPath(ctx, entity, path);
  // Charge only for the steps actually taken: a unit stopped by fire or a mine
  // should not also be billed for the distance it never covered.
  resources.ap = Math.max(0, resources.ap - stepsTaken * AP_PER_TILE);
  return ok(stepsTaken);
}

export function castAction(
  ctx: SimContext,
  entity: EntityId,
  spell: SpellId,
  target: Coord,
): Result<CastReport, ActionFailure> {
  if (isIncapacitated(ctx, entity)) return err<ActionFailure>('incapacitated');
  const result = castSpell(ctx, entity, spell, target);
  return result.ok ? ok(result.value) : err<ActionFailure>({ cast: result.error });
}

/** Bank the turn: spend nothing, shed a little extra heat. */
export function waitAction(ctx: SimContext, entity: EntityId): void {
  const resources = ctx.world.resources.get(entity);
  if (!resources) return;
  const vented = Math.min(resources.heat, resources.heatDecay);
  if (vented <= 0) return;
  resources.heat -= vented;
  ctx.emit({ kind: 'entropy.vented', entity, amount: vented, heat: resources.heat });
}
