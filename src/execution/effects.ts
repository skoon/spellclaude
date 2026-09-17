import type { EntityId } from '../core/ids';
import { chebyshev, directionTowards, type Coord } from '../grid/coords';
import { entitiesWithin } from '../entities/queries';
import type { SimContext } from '../sim/context';
import type { CompiledSpell } from '../spells/compiler';
import type { EffectSpec } from '../spells/effects';
import { describeEffect } from '../spells/effects';
import { describePredicate, evaluatePredicate } from '../spells/predicates';
import { applyStatus, consumeStatus } from '../status/apply';
import { heal } from './damage';
import { hitTile, isLegalVictim, type HitSource } from './elementalHit';
import { applyKnockback, pullToward } from './knockback';
import { createSurfaceAt } from './surfaceSystem';

export interface EffectScope {
  readonly caster: EntityId;
  readonly spell: CompiledSpell;
  /** Where the effect is centred. */
  readonly at: Coord;
  /** The entity that triggered it, when there was one. */
  readonly target: EntityId | null;
}

const hitSource = (scope: EffectScope): HitSource => ({
  caster: scope.caster,
  friendlyFire: scope.spell.friendlyFire,
});

/** The entity an effect acts on: the explicit target, else whoever stands on the centre tile. */
function subjectOf(ctx: SimContext, scope: EffectScope): EntityId | null {
  if (scope.target !== null && ctx.world.isAlive(scope.target)) return scope.target;
  return ctx.world.entityAt(scope.at);
}

/**
 * Execute one effect specification at a point in space.
 *
 * The recursive cases (`sequence`, `conditional`, `consume_status`) are bounded
 * at compile time by `validateDefinition`, so no runtime depth guard is needed
 * here — the trigger layer above is what can loop, and that one is budgeted.
 */
export function resolveEffect(ctx: SimContext, effect: EffectSpec, scope: EffectScope): void {
  switch (effect.kind) {
    case 'damage': {
      hitTile(ctx, hitSource(scope), scope.at, effect.element, effect.power, { tags: ['effect'] });
      return;
    }

    case 'burst': {
      for (const tile of ctx.grid.topology.disc(scope.at, effect.radius)) {
        if (!ctx.grid.inBounds(tile)) continue;
        const distance = chebyshev(scope.at, tile);
        const falloff = Math.max(0.25, 1 - effect.falloff * distance);
        hitTile(ctx, hitSource(scope), tile, effect.element, effect.power * falloff, {
          tags: ['burst'],
          // Residue only at the centre, or a burst paves the whole area.
          leaveSurface: distance === 0,
        });
      }
      return;
    }

    case 'apply_status': {
      const subject = subjectOf(ctx, scope);
      if (subject === null || !isLegalVictim(ctx, hitSource(scope), subject)) return;
      applyStatus(ctx, subject, effect.status, effect.duration, {
        stacks: effect.stacks,
        potency: effect.potency,
        source: scope.caster,
      });
      return;
    }

    case 'create_surface': {
      for (const tile of ctx.grid.topology.disc(scope.at, effect.radius)) {
        if (!ctx.grid.inBounds(tile) || ctx.grid.blocksMove(tile)) continue;
        createSurfaceAt(ctx, tile, effect.surface, effect.amount, effect.duration);
      }
      return;
    }

    case 'push': {
      const subject = subjectOf(ctx, scope);
      if (subject === null) return;
      const casterPosition = ctx.world.positionOf(scope.caster);
      const subjectPosition = ctx.world.positionOf(subject);
      if (!subjectPosition) return;
      const from = casterPosition ?? scope.at;
      applyKnockback(ctx, subject, directionTowards(from, subjectPosition), effect.distance);
      return;
    }

    case 'pull': {
      // Snapshot before moving: pulling mutates positions mid-iteration.
      const victims = entitiesWithin(ctx.world, scope.at, effect.radius).filter((id) =>
        isLegalVictim(ctx, hitSource(scope), id),
      );
      for (const victim of victims) pullToward(ctx, victim, scope.at, effect.distance);
      return;
    }

    case 'heal': {
      const subject = subjectOf(ctx, scope) ?? scope.caster;
      heal(ctx, subject, effect.amount);
      return;
    }

    case 'vent_heat': {
      const resources = ctx.world.resources.get(scope.caster);
      if (!resources) return;
      const vented = Math.min(effect.amount, resources.heat);
      resources.heat -= vented;
      ctx.emit({ kind: 'entropy.vented', entity: scope.caster, amount: vented, heat: resources.heat });
      return;
    }

    case 'consume_status': {
      const subject = subjectOf(ctx, scope);
      if (subject === null) return;
      const consumed = consumeStatus(ctx, subject, effect.status, describeEffect(effect.then));
      if (!consumed) return;
      resolveEffect(ctx, effect.then, scope);
      return;
    }

    case 'conditional': {
      const result = evaluatePredicate(effect.predicate, {
        world: ctx.world,
        grid: ctx.grid,
        caster: scope.caster,
        target: subjectOf(ctx, scope),
        at: scope.at,
      });
      ctx.emit({
        kind: 'condition.evaluated',
        predicate: describePredicate(effect.predicate),
        at: scope.at,
        result,
      });
      const branch = result ? effect.then : effect.otherwise;
      if (branch) resolveEffect(ctx, branch, scope);
      return;
    }

    case 'sequence': {
      for (const child of effect.effects) resolveEffect(ctx, child, scope);
      return;
    }
  }
}
