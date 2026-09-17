import type { SimContext } from '../sim/context';
import { describePredicate, evaluatePredicate } from '../spells/predicates';
import { triggersFor, type TriggerKind } from '../spells/nodes';
import { resolveEffect, type EffectScope } from './effects';

/**
 * Fire every trigger of a given kind attached to the spell.
 *
 * Trigger depth is budgeted rather than trusted. A player can absolutely craft
 * `on_kill -> burst -> kills something -> on_kill`, and that is a *good* spell;
 * it just has to terminate. Exhausting the budget emits `budget.exceeded` so
 * the truncation shows up in the log instead of quietly changing the result.
 */
export function fireTrigger(ctx: SimContext, on: TriggerKind, scope: EffectScope): void {
  const modifiers = triggersFor(scope.spell.modifiers, on);
  if (modifiers.length === 0) return;

  if (!ctx.budget.enterTrigger()) {
    if (ctx.budget.shouldReport('trigger_depth')) {
      ctx.emit({ kind: 'budget.exceeded', what: 'trigger_depth', limit: ctx.budget.limitFor('trigger_depth') });
    }
    return;
  }

  try {
    for (const modifier of modifiers) {
      ctx.emit({
        kind: 'trigger.fired',
        trigger: on,
        source: scope.spell.id,
        at: scope.at,
        depth: ctx.budget.triggerDepth,
      });
      resolveEffect(ctx, modifier.effect, scope);
    }
  } finally {
    ctx.budget.exitTrigger();
  }
}

/**
 * Evaluate the spell's `conditional` modifiers at a point of impact.
 *
 * Separate from `fireTrigger` because conditionals are not events — they are
 * inline branches evaluated every time the spell connects, which is what makes
 * "if the target is Burning, consume the burn for a concussive blast" work.
 */
export function fireConditionals(ctx: SimContext, scope: EffectScope): void {
  const conditionals = scope.spell.modifiers.filter(
    (m): m is Extract<typeof m, { kind: 'conditional' }> => m.kind === 'conditional',
  );
  if (conditionals.length === 0) return;

  if (!ctx.budget.enterTrigger()) {
    if (ctx.budget.shouldReport('trigger_depth')) {
      ctx.emit({ kind: 'budget.exceeded', what: 'trigger_depth', limit: ctx.budget.limitFor('trigger_depth') });
    }
    return;
  }

  try {
    for (const conditional of conditionals) {
      const result = evaluatePredicate(conditional.predicate, {
        world: ctx.world,
        grid: ctx.grid,
        caster: scope.caster,
        target: scope.target,
        at: scope.at,
      });
      ctx.emit({
        kind: 'condition.evaluated',
        predicate: describePredicate(conditional.predicate),
        at: scope.at,
        result,
      });
      const branch = result ? conditional.then : conditional.otherwise;
      if (branch) resolveEffect(ctx, branch, scope);
    }
  } finally {
    ctx.budget.exitTrigger();
  }
}
