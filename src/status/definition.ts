import type { EntityId } from '../core/ids';
import type { Coord } from '../grid/coords';
import type { ActiveStatus } from '../entities/components';
import type { DamagePacket } from '../sim/damagePacket';
import type { SimContext } from '../sim/context';
import type { StatusId } from './ids';

export type StackingRule =
  /** Re-applying resets the timer. */
  | 'refresh'
  /** Re-applying adds a stack and resets the timer. */
  | 'stack'
  /** Re-applying raises potency rather than count. */
  | 'intensify'
  /** Re-applying does nothing while it is active. */
  | 'ignore';

/**
 * A status is a set of decoupled listeners, not a subclass.
 *
 * Nothing in the combat pipeline knows what "burning" is; it knows that some
 * statuses want `onTurnStart`, and it calls them in a fixed order. New statuses
 * are content, not engine changes.
 */
export interface StatusDefinition {
  readonly id: StatusId;
  readonly name: string;
  readonly stacking: StackingRule;
  readonly maxStacks: number;
  readonly tags: readonly string[];

  /** AP removed at the start of the afflicted entity's turn. */
  readonly apPenalty?: number;
  /** The entity may not act at all while this is active. */
  readonly preventsAction?: boolean;

  onApply?(ctx: SimContext, self: ActiveStatus, entity: EntityId): void;
  onTurnStart?(ctx: SimContext, self: ActiveStatus, entity: EntityId): void;
  onTurnEnd?(ctx: SimContext, self: ActiveStatus, entity: EntityId): void;
  /** Transform incoming damage. Return the packet unchanged to opt out. */
  onIncomingDamage?(ctx: SimContext, self: ActiveStatus, entity: EntityId, packet: DamagePacket): DamagePacket;
  onMoved?(ctx: SimContext, self: ActiveStatus, entity: EntityId, from: Coord, to: Coord): void;
  onRemoved?(ctx: SimContext, self: ActiveStatus, entity: EntityId): void;
}
