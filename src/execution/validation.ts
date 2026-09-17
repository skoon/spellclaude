import { err, ok, type Result } from '../core/result';
import type { EntityId, SpellId } from '../core/ids';
import { chebyshev, type Coord } from '../grid/coords';
import { hasLineOfSight } from '../grid/los';
import { isAlliedWith } from '../entities/queries';
import type { SimContext } from '../sim/context';
import type { CastRejection } from '../sim/events';
import type { CompiledSpell } from '../spells/compiler';
import { isIncapacitated } from '../status/apply';

export interface CastPlan {
  readonly caster: EntityId;
  readonly spell: CompiledSpell;
  readonly targetCoord: Coord;
  readonly targetEntity: EntityId | null;
}

/**
 * Stage 1 of the cast pipeline: can this cast legally happen?
 *
 * Pure — it reads the world and returns a verdict, mutating nothing. The AI
 * calls it to filter its candidate actions, and the UI calls it to grey out
 * illegal targets, using exactly the code that will adjudicate the real cast.
 */
export function validateCast(
  ctx: SimContext,
  caster: EntityId,
  spellId: SpellId,
  targetCoord: Coord,
): Result<CastPlan, CastRejection> {
  const { world, grid } = ctx;

  if (!world.isAlive(caster)) return err<CastRejection>('caster_incapacitated');
  if (isIncapacitated(ctx, caster)) return err<CastRejection>('caster_incapacitated');

  const spell = ctx.spell(spellId);
  const knows = world.casters.get(caster)?.knownSpells.includes(spellId) ?? false;
  if (!spell || !knows) return err<CastRejection>('unknown_spell');

  const cooldown = world.casters.get(caster)?.cooldowns.get(spellId) ?? 0;
  if (cooldown > 0) return err<CastRejection>('on_cooldown');

  const resources = world.resources.get(caster);
  if (!resources) return err<CastRejection>('caster_incapacitated');
  if (resources.ap < spell.apCost) return err<CastRejection>('not_enough_ap');
  if (resources.mana < spell.manaCost) return err<CastRejection>('not_enough_mana');

  const origin = world.positionOf(caster);
  if (!origin) return err<CastRejection>('caster_incapacitated');

  const resolvedTarget = spell.targeting === 'self' ? origin : targetCoord;
  if (!grid.inBounds(resolvedTarget)) return err<CastRejection>('target_out_of_bounds');

  if (spell.targeting !== 'self') {
    if (chebyshev(origin, resolvedTarget) > spell.range) return err<CastRejection>('out_of_range');
    if (spell.requiresLineOfSight) {
      // A blinded caster cannot aim anything that needs a sightline.
      if (world.hasStatus(caster, 'blinded')) return err<CastRejection>('no_line_of_sight');
      if (!hasLineOfSight(grid, origin, resolvedTarget).visible) {
        return err<CastRejection>('no_line_of_sight');
      }
    }
  }

  const targetEntity = world.entityAt(resolvedTarget);
  if (spell.targeting === 'entity' && targetEntity === null) return err<CastRejection>('illegal_target');

  // The friendly-fire gate is about *aiming* at a friend, so it does not apply
  // to self-targeted shapes: the caster always occupies its own target tile, and
  // gating on that would make a Safeguarded aura impossible to cast at all.
  // Safeguard still spares allies during resolution, in `isLegalVictim`.
  if (!spell.friendlyFire && spell.targeting !== 'self' && targetEntity !== null) {
    if (targetEntity === caster || isAlliedWith(world, caster, targetEntity)) {
      return err<CastRejection>('friendly_fire_blocked');
    }
  }

  return ok({ caster, spell, targetCoord: resolvedTarget, targetEntity });
}

/** Convenience wrapper for callers that only need a yes/no. */
export function canCast(ctx: SimContext, caster: EntityId, spellId: SpellId, targetCoord: Coord): boolean {
  return validateCast(ctx, caster, spellId, targetCoord).ok;
}
