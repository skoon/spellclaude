import type { EntityId } from '../core/ids';
import { chebyshev, lineTiles, type Coord } from '../grid/coords';
import { coverBetween } from '../grid/cover';
import { isAlliedWith, isHostileTo } from '../entities/queries';
import { TUNING } from '../content/tuning';
import type { SimContext } from '../sim/context';
import type { CompiledSpell } from '../spells/compiler';
import type { ElementKind } from '../spells/elements';

export interface SpellForecast {
  /** Tiles the spell is expected to touch. Doubles as the telegraph overlay. */
  readonly tiles: Coord[];
  readonly enemiesHit: EntityId[];
  readonly alliesHit: EntityId[];
  readonly estimatedDamage: number;
  readonly estimatedFriendlyDamage: number;
  readonly likelyKills: EntityId[];
}

/**
 * Predict roughly what a spell will do, without running it.
 *
 * Used for three things that must agree with each other: the enemy AI's
 * scoring, the telegraph the player sees, and (eventually) the targeting
 * preview in the UI. One estimator means the warning tiles can never disagree
 * with the AI's own plan.
 *
 * It is deliberately an *estimate* — it does not simulate bounces, forks or
 * trigger chains. Overestimating a spell's reach would make telegraphs lie, so
 * it models the primary shape only and lets secondary effects be a surprise in
 * the player's favour.
 */
export function forecastSpell(
  ctx: SimContext,
  caster: EntityId,
  spell: CompiledSpell,
  target: Coord,
): SpellForecast {
  const origin = ctx.world.positionOf(caster) ?? target;
  const tiles = footprint(ctx, spell, origin, target);

  const enemiesHit: EntityId[] = [];
  const alliesHit: EntityId[] = [];
  const likelyKills: EntityId[] = [];
  let estimatedDamage = 0;
  let estimatedFriendlyDamage = 0;

  for (const tile of tiles) {
    const occupant = ctx.world.entityAt(tile);
    if (occupant === null || occupant === caster) continue;

    const distance = chebyshev(target, tile);
    const falloff = spell.areaOfEffect > 0 ? Math.max(0.25, 1 - 0.25 * distance) : 1;
    const cover = coverBetween(ctx.grid, origin, tile);
    const combo = comboMultiplier(ctx, occupant, spell.element.kind);
    const expected = spell.power * falloff * cover.damageMultiplier * combo;

    if (isHostileTo(ctx.world, caster, occupant)) {
      enemiesHit.push(occupant);
      estimatedDamage += expected;
      const health = ctx.world.healths.get(occupant);
      if (health && expected >= health.current) likelyKills.push(occupant);
    } else if (isAlliedWith(ctx.world, caster, occupant)) {
      alliesHit.push(occupant);
      if (spell.friendlyFire) estimatedFriendlyDamage += expected;
    }
  }

  return { tiles, enemiesHit, alliesHit, estimatedDamage, estimatedFriendlyDamage, likelyKills };
}

/** The tiles a spell's primary shape covers. */
export function footprint(ctx: SimContext, spell: CompiledSpell, origin: Coord, target: Coord): Coord[] {
  const inBounds = (c: Coord): boolean => ctx.grid.inBounds(c);

  switch (spell.shape.kind) {
    case 'projectile':
    case 'beam': {
      const line = lineTiles(origin, target).slice(1);
      const out: Coord[] = [];
      for (const tile of line) {
        if (!inBounds(tile) || ctx.grid.blocksMove(tile)) break;
        out.push(tile);
        // A projectile stops at the first body; a beam does not.
        if (spell.shape.kind === 'projectile' && ctx.world.entityAt(tile) !== null) break;
      }
      return out;
    }
    case 'burst':
    case 'remote_mine':
    case 'lingering_zone':
      return ctx.grid.topology.disc(target, spell.areaOfEffect).filter(inBounds);
    case 'self_aura':
      return ctx.grid.topology.disc(origin, spell.areaOfEffect).filter(inBounds);
    case 'chain_arc': {
      const out = [target];
      let from = target;
      for (let i = 0; i < spell.shape.chains - 1; i++) {
        const next = ctx.grid.topology
          .disc(from, spell.shape.chainRange)
          .filter(inBounds)
          .find((tile) => {
            const occupant = ctx.world.entityAt(tile);
            return occupant !== null && !out.some((t) => t.x === tile.x && t.y === tile.y);
          });
        if (!next) break;
        out.push(next);
        from = next;
      }
      return out;
    }
  }
}

/** Multiplier the known elemental combos would grant against this victim right now. */
function comboMultiplier(ctx: SimContext, victim: EntityId, element: ElementKind): number {
  const has = (id: Parameters<typeof ctx.world.hasStatus>[1]): boolean => ctx.world.hasStatus(victim, id);
  if (element === 'kinetic' && has('frozen')) return TUNING.combos.shatterMultiplier;
  if (element === 'voltage' && has('wet')) return TUNING.combos.conductionMultiplier;
  if (element === 'pyro' && has('oiled')) return TUNING.combos.ignitionMultiplier;
  if (element === 'pyro' && has('wet')) return 0.6;
  if (element === 'void' && has('void_marked')) return 1.5;
  return 1;
}
