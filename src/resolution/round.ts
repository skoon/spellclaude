import { chebyshev } from '../grid/coords';
import { APOSTATE } from '../grammar/catalog';
import { err, ok, type Result } from '../core/result';
import { blocksMovement, elevationAt, inBounds, tileAt, unitAt, unitById, livingUnits } from '../tactics/board';
import type { Ctx } from '../tactics/context';
import { dealDamage, settleDeaths } from '../tactics/damage';
import type { Coord } from '../tactics/events';
import { hasStatus, tickStatuses } from '../tactics/statuses';
import { applyContact, upkeepTerrain } from '../tactics/terrain';
import type { Unit } from '../tactics/types';
import { enterTile, expireTraps, fireDelayed, tickZones } from './engine';

/**
 * Round structure (GAME_DESIGN.md §3.3):
 *   Omen → turns → round end.
 */

export function beginRound(ctx: Ctx): void {
  ctx.emit({ kind: 'round.omen', round: ctx.state.round });
  upkeepTerrain(ctx);
  // Zones that a delayed clause creates this Omen already struck on landing; they tick from next round.
  const standing = new Set(ctx.state.persistents.filter((p) => p.kind === 'zone').map((p) => p.id));
  fireDelayed(ctx);
  tickZones(ctx, standing);
  settleDeaths(ctx, null);
}

/**
 * `tickStatuses: false` is for encounters, where each unit's statuses count
 * down at the end of its own turn instead — otherwise anything an enemy
 * applies during its turn would expire before you ever act under it.
 */
export function endRound(ctx: Ctx, options: { tickStatuses?: boolean } = {}): void {
  if (options.tickStatuses ?? true) for (const unit of livingUnits(ctx.state)) tickStatuses(ctx, unit);
  expireTraps(ctx);
  ctx.emit({ kind: 'round.ended', round: ctx.state.round });
  ctx.state.round += 1;
}

export function beginTurn(ctx: Ctx, unit: Unit): void {
  if (!unit.alive) return;
  ctx.emit({ kind: 'turn.began', unit: unit.id });

  unit.ap = hasStatus(unit, 'frozen') ? 0 : unit.apMax + (hasStatus(unit, 'hastened') ? 1 : 0);
  unit.mana = Math.min(unit.manaMax, unit.mana + unit.manaRegen);
  for (const slot of unit.spells) slot.cooldown = Math.max(0, slot.cooldown - 1);

  if (hasStatus(unit, 'burning')) dealDamage(ctx, unit, 3, 'fire', null, ['burning']);
  if (unit.statuses.rot) dealDamage(ctx, unit, unit.statuses.rot.stacks, 'decay', null, ['rot']);
  applyContact(ctx, unit, null);
  settleDeaths(ctx, null);
}

export function endTurn(ctx: Ctx, unit: Unit): void {
  if (unit.alive && unit.flux > 0) {
    const amount = Math.min(unit.flux, unit.fluxDecay);
    unit.flux -= amount;
    ctx.emit({ kind: 'flux.vented', unit: unit.id, amount, flux: unit.flux });
  }
  ctx.emit({ kind: 'turn.ended', unit: unit.id });
}

export type StrideRejection = 'dead' | 'no_ap' | 'cannot_move' | 'too_far' | 'blocked';

/**
 * Stride: 1 AP, up to 3 tiles (GAME_DESIGN.md §3.3). Every tile entered
 * applies its terrain and can spring a trap; ice carries you one tile further;
 * rubble ends the stride.
 */
export function stride(ctx: Ctx, unitId: number, path: readonly Coord[]): Result<number, StrideRejection> {
  const unit = unitById(ctx.state, unitId);
  if (!unit?.alive) return err<StrideRejection>('dead');
  if (unit.ap < 1) return err<StrideRejection>('no_ap');
  if (hasStatus(unit, 'frozen') || hasStatus(unit, 'rooted') || hasStatus(unit, 'shocked') || hasStatus(unit, 'lifted')) {
    return err<StrideRejection>('cannot_move');
  }
  if (path.length === 0 || path.length > APOSTATE.strideTiles) return err<StrideRejection>('too_far');

  let cursor: Coord = unit;
  for (const step of path) {
    if (chebyshev(cursor, step) !== 1 || !canStepOnto(ctx, cursor, step)) return err<StrideRejection>('blocked');
    cursor = step;
  }

  unit.ap -= 1;
  let moved = 0;
  for (const step of path) {
    if (!unit.alive || !canStepOnto(ctx, unit, step)) break;
    const from = { x: unit.x, y: unit.y };
    unit.x = step.x;
    unit.y = step.y;
    moved += 1;
    ctx.emit({ kind: 'moved', unit: unit.id, from, to: step, cause: 'stride' });
    enterTile(ctx, unit, null);

    if (tileAt(ctx.state.board, unit)?.ground?.kind === 'ice') {
      const slide = { x: unit.x + (step.x - from.x), y: unit.y + (step.y - from.y) };
      if (canStepOnto(ctx, unit, slide)) {
        const before = { x: unit.x, y: unit.y };
        unit.x = slide.x;
        unit.y = slide.y;
        ctx.emit({ kind: 'moved', unit: unit.id, from: before, to: slide, cause: 'slide' });
        enterTile(ctx, unit, null);
      }
      break;
    }
    if (tileAt(ctx.state.board, unit)?.ground?.kind === 'rubble') break;
  }
  settleDeaths(ctx, null);
  return ok(moved);
}

function canStepOnto(ctx: Ctx, from: Coord, to: Coord): boolean {
  const board = ctx.state.board;
  if (!inBounds(board, to) || blocksMovement(board, to) || unitAt(ctx.state, to)) return false;
  if (tileAt(board, to)?.kind === 'chasm') return false;
  return Math.abs(elevationAt(board, to) - elevationAt(board, from)) <= 1;
}
