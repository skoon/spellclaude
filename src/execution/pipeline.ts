import { err, ok, type Result } from '../core/result';
import type { EntityId, SpellId } from '../core/ids';
import type { Coord } from '../grid/coords';
import type { SimContext } from '../sim/context';
import type { BacklashOutcome, CastRejection, GameEvent } from '../sim/events';
import { TUNING } from '../content/tuning';
import { ELEMENT_KINDS } from '../spells/elements';
import type { CompiledSpell } from '../spells/compiler';
import { dealDamage } from './damage';
import { gainEntropy } from './entropy';
import { simulateSpell } from './simulate';
import { validateCast, type CastPlan } from './validation';

export interface CastReport {
  readonly plan: CastPlan;
  readonly backlash: BacklashOutcome;
  /** Every event this cast produced, in order. */
  readonly events: readonly GameEvent[];
}

/**
 * The cast pipeline, end to end.
 *
 *   validate -> commit -> backlash -> simulate -> report
 *
 * Resources are spent before the spell resolves, and they stay spent whatever
 * happens next: a fizzle costs you the mana. That is the entire point of the
 * entropy economy — overreaching has to be able to waste a turn, or it is not a
 * real decision.
 */
export function castSpell(
  ctx: SimContext,
  caster: EntityId,
  spellId: SpellId,
  targetCoord: Coord,
): Result<CastReport, CastRejection> {
  const validation = validateCast(ctx, caster, spellId, targetCoord);
  if (!validation.ok) {
    ctx.emit({ kind: 'cast.rejected', caster, spell: spellId, reason: validation.error });
    return err(validation.error);
  }

  const plan = validation.value;
  const mark = ctx.bus.mark();
  ctx.budget.reset();

  ctx.emit({ kind: 'cast.begun', caster, spell: spellId, target: plan.targetCoord });

  // --- stage 2: commit resources ---
  const resources = ctx.world.resources.get(caster)!;
  resources.ap -= plan.spell.apCost;
  resources.mana -= plan.spell.manaCost;
  ctx.emit({ kind: 'resource.spent', entity: caster, ap: plan.spell.apCost, mana: plan.spell.manaCost });

  if (plan.spell.cooldown > 0) {
    ctx.world.casters.get(caster)?.cooldowns.set(spellId, plan.spell.cooldown);
    ctx.emit({ kind: 'cooldown.set', entity: caster, spell: spellId, rounds: plan.spell.cooldown });
  }

  const roll = gainEntropy(ctx, caster, plan.spell.entropy);

  // --- stage 3: backlash may rewrite the cast ---
  const resolved = applyBacklash(ctx, plan, roll.outcome, roll.severity);
  if (resolved === null) {
    ctx.emit({ kind: 'cast.completed', caster, spell: spellId });
    return ok({ plan, backlash: roll.outcome, events: ctx.bus.since(mark) });
  }

  // --- stage 4: simulate and resolve ---
  simulateSpell(ctx, resolved.spell, caster, resolved.targetCoord, resolved.targetEntity);

  ctx.emit({ kind: 'cast.completed', caster, spell: spellId });
  return ok({ plan, backlash: roll.outcome, events: ctx.bus.since(mark) });
}

/**
 * Turn a backlash outcome into an altered cast.
 *
 * Returns `null` when the spell never leaves the caster's hands.
 */
function applyBacklash(
  ctx: SimContext,
  plan: CastPlan,
  outcome: BacklashOutcome,
  severity: number,
): CastPlan | null {
  if (outcome === 'none') return plan;

  const report = (detail: string): void => {
    ctx.emit({
      kind: 'entropy.backlash',
      entity: plan.caster,
      outcome,
      severity: Math.round(severity * 10) / 10,
      detail,
    });
  };

  switch (outcome) {
    case 'fizzle': {
      report('The matrix collapses. Resources are spent; nothing is cast.');
      return null;
    }

    case 'misfire': {
      // Scatter the impact point; the spell still fires, just not where aimed.
      const scatter = ctx.rng.fork('misfire');
      const offset = {
        x: plan.targetCoord.x + scatter.range(-2, 2),
        y: plan.targetCoord.y + scatter.range(-2, 2),
      };
      const landing = ctx.grid.inBounds(offset) ? offset : plan.targetCoord;
      report(`The vector slips: impact displaced to (${landing.x},${landing.y}).`);
      return { ...plan, targetCoord: landing, targetEntity: ctx.world.entityAt(landing) };
    }

    case 'surge': {
      const selfDamage = Math.max(
        1,
        Math.round(severity * TUNING.entropy.surgeSelfDamagePerPoint),
      );
      report(`Overflow amplifies the spell and burns the caster for ${selfDamage}.`);
      dealDamage(ctx, null, plan.caster, selfDamage, 'void', ['backlash', 'surge']);
      if (!ctx.world.isAlive(plan.caster)) return null;
      const amplified: CompiledSpell = { ...plan.spell, power: Math.round(plan.spell.power * 1.5) };
      return { ...plan, spell: amplified };
    }

    case 'wild_surge': {
      const wild = ctx.rng.fork('wild_surge');
      const element = wild.pick(ELEMENT_KINDS);
      report(`The essence destabilises into ${element}.`);
      dealDamage(ctx, null, plan.caster, TUNING.entropy.wildSurgeBaseDamage, 'void', ['backlash', 'wild']);
      if (!ctx.world.isAlive(plan.caster)) return null;
      const mutated: CompiledSpell = { ...plan.spell, element: { ...plan.spell.element, kind: element } };
      return { ...plan, spell: mutated };
    }
  }
}
