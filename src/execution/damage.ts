import type { EntityId } from '../core/ids';
import type { ElementKind } from '../spells/elements';
import type { SimContext } from '../sim/context';
import { makePacket, type DamagePacket } from '../sim/damagePacket';
import { applyDamageHooks } from '../status/apply';
import { resolveElementalCombos } from '../status/combos';

/**
 * The single funnel every point of damage passes through.
 *
 * Order is load-bearing:
 *   combos -> status hooks -> resistances -> armor -> application
 * Combos run first so amplification applies to the raw hit rather than to
 * whatever survives armor; armor runs last so it is a flat floor, not a
 * multiplier on a multiplier.
 */
export function applyDamage(ctx: SimContext, initial: DamagePacket): number {
  const { world } = ctx;
  const target = initial.target;
  if (!world.isAlive(target)) return 0;

  const raw = initial.amount;
  let packet = resolveElementalCombos(ctx, initial);
  if (!world.isAlive(target)) return 0;

  packet = applyDamageHooks(ctx, target, packet);

  const health = world.healths.get(target);
  if (!health) return 0;

  const resistance = health.resistances[packet.element] ?? 0;
  let amount = packet.amount * (1 - resistance);

  if (!packet.ignoresArmor) amount -= health.armor;
  amount = Math.max(1, Math.round(amount));

  health.current -= amount;
  ctx.emit({
    kind: 'damage.dealt',
    source: packet.source,
    target,
    amount,
    raw: Math.round(raw),
    element: packet.element,
    tags: packet.tags,
  });

  if (health.current <= 0) killEntity(ctx, target, packet.source);
  return amount;
}

export function dealDamage(
  ctx: SimContext,
  source: EntityId | null,
  target: EntityId,
  amount: number,
  element: ElementKind,
  tags: readonly string[] = [],
): number {
  return applyDamage(ctx, makePacket(source, target, amount, element, tags));
}

export function heal(ctx: SimContext, target: EntityId, amount: number): number {
  const health = ctx.world.healths.get(target);
  if (!health || !ctx.world.isAlive(target)) return 0;
  const healed = Math.min(amount, health.max - health.current);
  if (healed <= 0) return 0;
  health.current += healed;
  ctx.emit({ kind: 'entity.healed', target, amount: healed });
  return healed;
}

/**
 * Kill and remove.
 *
 * `entity.died` is emitted *before* despawn so `on_kill` listeners can still
 * read the victim's position and components — the tile is only freed afterward.
 */
export function killEntity(ctx: SimContext, entity: EntityId, killer: EntityId | null): void {
  const health = ctx.world.healths.get(entity);
  if (health) health.current = 0;
  ctx.emit({ kind: 'entity.died', entity, killer });
  ctx.world.despawn(entity);
}
