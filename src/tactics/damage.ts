import type { SourceId } from '../grammar/types';
import { tileAt } from './board';
import type { Ctx } from './context';
import type { Unit } from './types';

/**
 * Apply damage that has already been calculated. Death is *not* decided here:
 * it waits for the Settle step, so everything struck by one clause is struck
 * simultaneously — a unit killed by the first tile of a burst still took its
 * share of the effect before anything was removed.
 */
export function dealDamage(
  ctx: Ctx,
  unit: Unit,
  amount: number,
  source: SourceId | null,
  cause: number | null,
  notes: string[] = [],
  base: number = amount,
): number {
  if (!unit.alive || amount <= 0) return 0;
  unit.hp -= amount;
  ctx.emit({ kind: 'damage', cause, source, unit: unit.id, amount, base, notes });
  return amount;
}

export function heal(ctx: Ctx, unit: Unit, amount: number): number {
  if (!unit.alive || amount <= 0 || unit.statuses.rot) return 0;
  const healed = Math.min(amount, unit.maxHp - unit.hp);
  if (healed <= 0) return 0;
  unit.hp += healed;
  ctx.emit({ kind: 'healed', unit: unit.id, amount: healed });
  return healed;
}

/** The Settle step: everything at 0 HP dies now, together. Returns the dead with where they fell. */
export function settleDeaths(ctx: Ctx, cause: number | null): { unit: Unit; x: number; y: number }[] {
  const dead: { unit: Unit; x: number; y: number }[] = [];
  for (const unit of ctx.state.units) {
    if (!unit.alive || unit.hp > 0) continue;
    unit.hp = 0;
    unit.alive = false;
    dead.push({ unit, x: unit.x, y: unit.y });
    ctx.emit({ kind: 'died', unit: unit.id, cause });
    // Some bodies leave something behind — an Inkling bursts into a flammable slick.
    const tile = tileAt(ctx.state.board, unit);
    if (unit.deathGround && tile?.kind === 'floor' && !tile.ground) {
      tile.ground = { kind: unit.deathGround, remaining: null, source: null, potency: 0, restores: null };
      ctx.emit({ kind: 'terrain.created', at: { x: unit.x, y: unit.y }, layer: 'ground', terrain: unit.deathGround });
    }
  }
  return dead;
}
