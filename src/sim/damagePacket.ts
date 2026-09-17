import type { EntityId } from '../core/ids';
import type { ElementKind } from '../spells/elements';

/**
 * A damage attempt in flight.
 *
 * Deliberately mutable-by-transform: every stage of the damage pipeline
 * (combos, status hooks, cover, resistances, armor) returns a new packet, so
 * the final number can be traced back through the stages that produced it.
 */
export interface DamagePacket {
  readonly source: EntityId | null;
  readonly target: EntityId;
  readonly amount: number;
  readonly element: ElementKind;
  readonly tags: readonly string[];
  readonly ignoresArmor: boolean;
}

export function makePacket(
  source: EntityId | null,
  target: EntityId,
  amount: number,
  element: ElementKind,
  tags: readonly string[] = [],
): DamagePacket {
  return { source, target, amount, element, tags, ignoresArmor: false };
}

export function withAmount(packet: DamagePacket, amount: number, tag?: string): DamagePacket {
  return { ...packet, amount, tags: tag ? [...packet.tags, tag] : packet.tags };
}

export function scaled(packet: DamagePacket, multiplier: number, tag?: string): DamagePacket {
  return withAmount(packet, packet.amount * multiplier, tag);
}
