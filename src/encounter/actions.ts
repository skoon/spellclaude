import { chebyshev } from '../grid/coords';
import { APOSTATE } from '../grammar/catalog';
import { err, ok, type Result } from '../core/result';
import { arrivesFromFront } from '../resolution/engine';
import { hasSight, tileAt, unitAt, unitById } from '../tactics/board';
import type { Ctx } from '../tactics/context';
import { dealDamage, settleDeaths } from '../tactics/damage';
import type { Coord } from '../tactics/events';
import { hasStatus } from '../tactics/statuses';
import { removeGround, setGround } from '../tactics/terrain';
import type { Redaction } from '../tactics/types';
import type { EncounterState } from './types';

export type ActionRejection = 'dead' | 'no_ap' | 'frozen' | 'not_adjacent' | 'no_target' | 'used' | 'no_fixture' | 'out_of_reach';

function actor(ctx: Ctx, unitId: number): Result<NonNullable<ReturnType<typeof unitById>>, ActionRejection> {
  const unit = unitById(ctx.state, unitId);
  if (!unit?.alive) return err<ActionRejection>('dead');
  if (hasStatus(unit, 'frozen')) return err<ActionRejection>('frozen');
  if (unit.ap < 1) return err<ActionRejection>('no_ap');
  return ok(unit);
}

/** Basic Strike: 1 AP, an adjacent tile. A warded front turns half of it aside. */
export function basicStrike(ctx: Ctx, unitId: number, target: Coord): Result<number, ActionRejection> {
  const who = actor(ctx, unitId);
  if (!who.ok) return who;
  const unit = who.value;
  if (chebyshev(unit, target) !== 1) return err<ActionRejection>('not_adjacent');

  unit.ap -= 1;
  const victim = unitAt(ctx.state, target);
  if (!victim) {
    ctx.emit({ kind: 'struck', unit: unit.id, target: null, at: target, damage: 0 });
    return ok(0);
  }
  const warded = arrivesFromFront(victim, unit);
  const damage = warded ? Math.floor(unit.strike / 2) : unit.strike;
  dealDamage(ctx, victim, damage, null, null, ['strike', ...(warded ? ['warded front ½'] : [])], unit.strike);
  ctx.emit({ kind: 'struck', unit: unit.id, target: victim.id, at: target, damage });
  settleDeaths(ctx, null);
  return ok(damage);
}

/** Steady: 1 AP to shed 3 Flux. */
export function steady(ctx: Ctx, unitId: number): Result<number, ActionRejection> {
  const who = actor(ctx, unitId);
  if (!who.ok) return who;
  const unit = who.value;
  unit.ap -= 1;
  const amount = Math.min(unit.flux, APOSTATE.steady);
  unit.flux -= amount;
  ctx.emit({ kind: 'steadied', unit: unit.id, amount, flux: unit.flux });
  return ok(amount);
}

/**
 * Interact with an adjacent fixture: 1 AP.
 * Lever — drains the water it controls. Brazier — tips over, igniting flammable ground around it.
 */
export function interact(ctx: Ctx, encounter: EncounterState, unitId: number, fixtureId: string): Result<string, ActionRejection> {
  const who = actor(ctx, unitId);
  if (!who.ok) return who;
  const unit = who.value;
  const fixture = encounter.fixtures.find((f) => f.id === fixtureId);
  if (!fixture) return err<ActionRejection>('no_fixture');
  if (fixture.used) return err<ActionRejection>('used');
  if (chebyshev(unit, fixture) !== 1) return err<ActionRejection>('not_adjacent');

  unit.ap -= 1;
  fixture.used = true;
  let detail: string;
  switch (fixture.kind) {
    case 'lever': {
      let drained = 0;
      for (const at of fixture.tiles) {
        const ground = tileAt(ctx.state.board, at)?.ground;
        if (ground?.kind === 'puddle' || (ground?.kind === 'ice' && ground.restores === 'puddle')) {
          removeGround(ctx, at);
          drained += 1;
        }
      }
      detail = `The sluice closes; ${drained} tiles drain.`;
      break;
    }
    case 'brazier': {
      let lit = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const at = { x: fixture.x + dx, y: fixture.y + dy };
          const kind = tileAt(ctx.state.board, at)?.ground?.kind;
          if (kind === 'oil' || kind === 'ink' || kind === 'overgrowth') {
            setGround(ctx, at, 'flames', 3);
            ctx.emit({ kind: 'terrain.reacted', at, source: 'fire', from: kind, to: 'flames', reaction: 'ignite' });
            lit += 1;
          }
        }
      }
      detail = `The brazier tips; ${lit} tiles catch fire.`;
      break;
    }
  }
  ctx.emit({ kind: 'interacted', unit: unit.id, fixture: fixture.id, at: { x: fixture.x, y: fixture.y }, detail });
  return ok(detail);
}

export const REDACT_REACH = 5;
export const REDACT_ROUNDS = 2;

/**
 * Countermagic: strike out one glyph from a unit's grimoire for two rounds.
 * It takes the Source of the spell the target has leaned on most — the Canon
 * notices what you repeat.
 */
export function redact(ctx: Ctx, unitId: number, targetId: number): Result<Redaction, ActionRejection> {
  const who = actor(ctx, unitId);
  if (!who.ok) return who;
  const unit = who.value;
  const target = unitById(ctx.state, targetId);
  if (!target?.alive) return err<ActionRejection>('no_target');
  if (chebyshev(unit, target) > REDACT_REACH || !hasSight(ctx.state.board, unit, target)) return err<ActionRejection>('out_of_reach');

  const favourite = [...target.spells].sort((a, b) => b.casts - a.casts)[0];
  const source = favourite?.incantation.primary.source;
  if (!source) return err<ActionRejection>('no_target');

  unit.ap -= 1;
  const redaction: Redaction = { family: 'source', id: source, remaining: REDACT_ROUNDS, by: unit.id };
  target.redactions = [...target.redactions.filter((r) => !(r.family === 'source' && r.id === source)), redaction];
  ctx.emit({ kind: 'redacted', unit: target.id, by: unit.id, glyph: source, rounds: REDACT_ROUNDS });
  return ok(redaction);
}

/** Killing a redactor frees every glyph it was holding. */
export function liftOrphanedRedactions(ctx: Ctx): void {
  for (const unit of ctx.state.units) {
    const orphaned = unit.redactions.filter((r) => !unitById(ctx.state, r.by)?.alive);
    if (orphaned.length === 0) continue;
    unit.redactions = unit.redactions.filter((r) => !orphaned.includes(r));
    for (const r of orphaned) ctx.emit({ kind: 'redaction.lapsed', unit: unit.id, glyph: r.id });
  }
}

/** After each of the player's turns: redactions count down and lapse, so one lasts through two of your turns. */
export function tickRedactions(ctx: Ctx): void {
  for (const unit of ctx.state.units) {
    if (unit.redactions.length === 0) continue;
    const kept = [];
    for (const r of unit.redactions) {
      r.remaining -= 1;
      if (r.remaining > 0) kept.push(r);
      else ctx.emit({ kind: 'redaction.lapsed', unit: unit.id, glyph: r.id });
    }
    unit.redactions = kept;
  }
}
