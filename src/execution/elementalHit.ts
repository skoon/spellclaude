import type { EntityId } from '../core/ids';
import type { Coord } from '../grid/coords';
import { isAlliedWith } from '../entities/queries';
import type { SimContext } from '../sim/context';
import type { ElementKind } from '../spells/elements';
import { applyStatus } from '../status/apply';
import { dealDamage } from './damage';
import { applyElementToSurface, createSurfaceAt } from './surfaceSystem';

export interface HitSource {
  readonly caster: EntityId;
  readonly friendlyFire: boolean;
}

export interface HitOptions {
  readonly tags?: readonly string[];
  /** Skip the element's signature status (chains apply it only on the primary link). */
  readonly applyElementStatus?: boolean;
  /** Skip the element's residue surface. */
  readonly leaveSurface?: boolean;
}

/** Whether a spell is allowed to touch this entity at all. */
export function isLegalVictim(ctx: SimContext, source: HitSource, target: EntityId): boolean {
  if (!ctx.world.isAlive(target)) return false;
  if (source.friendlyFire) return true;
  if (target === source.caster) return false;
  return !isAlliedWith(ctx.world, source.caster, target);
}

/**
 * Deliver one element to one tile.
 *
 * The single primitive shared by projectiles, beams, bursts, chain links, mines
 * and zones. Everything that can hurt a tile does it through here, so surface
 * reactions, elemental statuses and residue can never be accidentally skipped
 * by a new shape.
 *
 * Order matters: the surface reacts *first*, and its multiplier applies to the
 * same hit — igniting an oil slick should burn the person standing in it now,
 * not next round.
 */
export function hitTile(
  ctx: SimContext,
  source: HitSource,
  at: Coord,
  element: ElementKind,
  power: number,
  options: HitOptions = {},
): number {
  if (!ctx.grid.inBounds(at)) return 0;

  const definition = ctx.spellRegistries.elements.require(element);
  const impact = applyElementToSurface(ctx, at, element, source.caster);

  let dealt = 0;
  const occupant = ctx.world.entityAt(at);
  if (occupant !== null && isLegalVictim(ctx, source, occupant)) {
    const amount = power * impact.damageMultiplier;
    dealt = dealDamage(ctx, source.caster, occupant, amount, element, options.tags ?? []);

    if (options.applyElementStatus !== false && definition.onHit && ctx.world.isAlive(occupant)) {
      applyStatus(ctx, occupant, definition.onHit.status, definition.onHit.duration, {
        stacks: definition.onHit.stacks,
        source: source.caster,
      });
    }
  }

  if (options.leaveSurface !== false && definition.leaves) {
    const { surface, radius, amount, duration } = definition.leaves;
    for (const tile of ctx.grid.topology.disc(at, radius)) {
      if (ctx.grid.inBounds(tile) && !ctx.grid.blocksMove(tile)) {
        createSurfaceAt(ctx, tile, surface, amount, duration);
      }
    }
  }

  return dealt;
}
