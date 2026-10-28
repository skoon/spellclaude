import { chebyshev, directionTowards } from '../grid/coords';
import { FORMS, SOURCES } from '../grammar/catalog';
import { paradoxChance } from '../grammar/lint';
import { priceUnderLaw } from '../grammar/law';
import type { Price } from '../grammar/price';
import { clauseStats } from '../grammar/stats';
import type { SourceId } from '../grammar/types';
import { walkLinks } from '../grammar/types';
import { validateIncantation } from '../grammar/validate';
import { err, ok, type Result } from '../core/result';
import { blocksMovement, hasSight, inBounds, tileAt, unitAt, unitById } from '../tactics/board';
import type { Ctx } from '../tactics/context';
import { dealDamage, settleDeaths } from '../tactics/damage';
import type { CastRejection, Coord, ParadoxOutcome } from '../tactics/events';
import { hasStatus } from '../tactics/statuses';
import type { QueuedClause, SpellSlot, Unit } from '../tactics/types';
import { causeRecord, resolve } from './engine';

export interface CastPlan {
  readonly caster: Unit;
  readonly slot: SpellSlot;
  readonly price: Price;
  readonly target: Coord;
  /** Instability this cast adds, including repetition strain. */
  readonly instability: number;
  readonly strain: number;
  readonly paradox: number;
}

export interface CastOptions {
  /** Previews resolve the certain branch; tests pin a specific outcome. */
  readonly forceParadox?: ParadoxOutcome;
}

/** Whether a cast is legal, and what it would cost. Pure: changes nothing. */
export function planCast(ctx: Ctx, casterId: number, slotId: string, target: Coord): Result<CastPlan, CastRejection> {
  const caster = unitById(ctx.state, casterId);
  if (!caster?.alive) return err<CastRejection>('dead');
  if (hasStatus(caster, 'frozen')) return err<CastRejection>('frozen');

  const slot = caster.spells.find((s) => s.id === slotId);
  if (!slot) return err<CastRejection>('no_spell');

  const validation = validateIncantation(slot.incantation);
  if (validation.errors.length > 0) return err<CastRejection>('invalid_spell');
  if (validation.sealed.length > 0) return err<CastRejection>('sealed');
  if (slot.cooldown > 0) return err<CastRejection>('on_cooldown');
  if (containsRedacted(slot.incantation, caster)) return err<CastRejection>('redacted');

  const price = priceUnderLaw(slot.incantation, ctx.state.law);
  if (caster.ap < price.ap) return err<CastRejection>('not_enough_ap');
  if (caster.mana < price.mana) return err<CastRejection>('not_enough_mana');
  if (!inBounds(ctx.state.board, target)) return err<CastRejection>('out_of_bounds');

  const primary = slot.incantation.primary;
  const form = FORMS[primary.form!];
  const stats = clauseStats(primary);
  const distance = chebyshev(caster, target);
  const reach = hasStatus(caster, 'blinded') ? Math.min(2, stats.reach) : stats.reach;

  if (distance === 0) return err<CastRejection>('no_direction');
  if (form.origin === 'thrown' && distance > reach) return err<CastRejection>('out_of_reach');
  if (form.origin === 'placed') {
    if (distance > reach) return err<CastRejection>('out_of_reach');
    if (!hasSight(ctx.state.board, caster, target)) return err<CastRejection>('no_line_of_sight');
    if (primary.form === 'trap' && (blocksMovement(ctx.state.board, target) || unitAt(ctx.state, target) || tileAt(ctx.state.board, target)?.kind !== 'floor')) {
      return err<CastRejection>('out_of_reach');
    }
  }

  const strain = slot.casts;
  const instability = price.instability + strain;
  return ok({ caster, slot, price, target, instability, strain, paradox: paradoxChance(caster.flux + instability, caster.composure) });
}

/** Does any clause of this spell use a glyph the caster has had struck out? */
export function containsRedacted(incantation: SpellSlot['incantation'], caster: Unit): boolean {
  if (caster.redactions.length === 0) return false;
  const clauses = [incantation.primary, ...walkLinks(incantation).map((l) => l.link.clause)];
  const triggers = walkLinks(incantation).map((l) => l.link.trigger);
  const hit = (ids: readonly (string | null)[], id: string): boolean => ids.some((g) => g !== null && (id === '*' || g === id));
  return caster.redactions.some((r) => {
    switch (r.family) {
      case 'source':
        return hit(clauses.map((c) => c.source), r.id);
      case 'form':
        return hit(clauses.map((c) => c.form), r.id);
      case 'behavior':
        return hit(clauses.flatMap((c) => c.behaviors), r.id);
      case 'inflection':
        return hit(clauses.flatMap((c) => c.inflections), r.id);
      case 'trigger':
        return hit(triggers, r.id);
    }
  });
}

const OUTCOMES: readonly { item: Exclude<ParadoxOutcome, 'none'>; weight: number }[] = [
  { item: 'fizzle', weight: 40 },
  { item: 'misfire', weight: 30 },
  { item: 'surge', weight: 20 },
  { item: 'wild', weight: 10 },
];

const COMMON_SOURCES: readonly SourceId[] = (Object.keys(SOURCES) as SourceId[]).filter((id) => !SOURCES[id].lost);

/**
 * Cast a prepared spell (GAME_DESIGN.md §2.8–2.9).
 *
 * Resources are spent before anything resolves and stay spent whatever
 * happens. Paradox is the only random roll in combat, and it is drawn from a
 * stream named after the cause, so the same seed always rolls the same way.
 */
export function castSpell(ctx: Ctx, casterId: number, slotId: string, target: Coord, options: CastOptions = {}): Result<number, CastRejection> {
  const planned = planCast(ctx, casterId, slotId, target);
  if (!planned.ok) {
    ctx.emit({ kind: 'cast.rejected', caster: casterId, slot: slotId, reason: planned.error });
    return err(planned.error);
  }
  const plan = planned.value;
  const { caster, slot, price } = plan;

  const cause = ctx.state.nextCause++;
  causeRecord(ctx.state, cause);
  ctx.emit({ kind: 'cast.begun', caster: caster.id, slot: slot.id, target, cause });

  caster.ap -= price.ap;
  caster.mana -= price.mana;
  caster.flux += plan.instability;
  slot.casts += 1;
  slot.cooldown = price.cooldown;
  ctx.emit({ kind: 'cast.paid', caster: caster.id, ap: price.ap, mana: price.mana, instability: price.instability, strain: plan.strain, flux: caster.flux });

  const roll = ctx.rng(`paradox:${cause}`);
  let outcome: ParadoxOutcome = 'none';
  if (options.forceParadox !== undefined) outcome = options.forceParadox;
  else if (plan.paradox > 0 && roll.next() < plan.paradox) outcome = roll.weighted(OUTCOMES);

  let aimAt = target;
  let surge = false;
  let sourceOverride: SourceId | null = null;
  let detail = 'The matrix holds.';

  switch (outcome) {
    case 'fizzle':
      detail = 'The spell contradicts itself and collapses. Resources are spent.';
      break;
    case 'misfire': {
      const offsets = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ dx, dy }))).filter((d) => d.dx || d.dy);
      const shift = roll.pick(offsets);
      const shifted = { x: target.x + shift.dx, y: target.y + shift.dy };
      if (inBounds(ctx.state.board, shifted) && !(shifted.x === caster.x && shifted.y === caster.y)) aimAt = shifted;
      detail = `The aim slips to (${aimAt.x},${aimAt.y}).`;
      break;
    }
    case 'surge':
      surge = true;
      dealDamage(ctx, caster, 3, null, cause, ['paradox surge']);
      detail = 'Overflow: +50% potency, and 3 damage to you.';
      break;
    case 'wild': {
      const current = slot.incantation.primary.source;
      sourceOverride = roll.pick(COMMON_SOURCES.filter((s) => s !== current));
      detail = `The essence destabilises into ${SOURCES[sourceOverride].name}.`;
      break;
    }
    case 'none':
      break;
  }
  ctx.emit({ kind: 'paradox.rolled', caster: caster.id, chance: plan.paradox, outcome, detail });

  if (outcome !== 'fizzle' && caster.hp > 0) {
    const q: QueuedClause = {
      cause,
      generation: 0,
      caster: caster.id,
      incantation: slot.incantation,
      path: [],
      aim: { origin: { x: caster.x, y: caster.y }, target: aimAt, heading: directionTowards(caster, aimAt) },
      anchorUnit: null,
      consume: null,
      surge,
      sourceOverride,
    };
    resolve(ctx, { q });
  }
  settleDeaths(ctx, cause);
  ctx.emit({ kind: 'cast.completed', caster: caster.id, cause });
  return ok(cause);
}
