import type { EntityId } from '../core/ids';
import type { ActiveStatus } from '../entities/components';
import type { SimContext } from '../sim/context';
import type { DamagePacket } from '../sim/damagePacket';
import type { StatusId } from './ids';

export interface ApplyStatusOptions {
  readonly stacks?: number;
  readonly potency?: number;
  readonly source?: EntityId | null;
}

/**
 * Apply or reinforce a status, honouring its stacking rule.
 *
 * Returns the live `ActiveStatus`, or `null` when the application was a no-op
 * (an `ignore`-rule status that was already present).
 */
export function applyStatus(
  ctx: SimContext,
  entity: EntityId,
  id: StatusId,
  duration: number,
  options: ApplyStatusOptions = {},
): ActiveStatus | null {
  if (!ctx.world.isAlive(entity)) return null;
  const definition = ctx.statusRegistry.require(id);
  const list = ctx.world.statusList(entity);
  const existing = list.find((s) => s.id === id);
  const stacks = options.stacks ?? 1;
  const potency = options.potency ?? 1;

  if (!existing) {
    const active: ActiveStatus = {
      id,
      stacks: Math.min(stacks, definition.maxStacks),
      duration,
      potency,
      source: options.source ?? null,
    };
    list.push(active);
    ctx.emit({ kind: 'status.applied', entity, status: id, stacks: active.stacks, duration });
    definition.onApply?.(ctx, active, entity);
    return active;
  }

  switch (definition.stacking) {
    case 'ignore':
      return existing;
    case 'refresh':
      existing.duration = Math.max(existing.duration, duration);
      ctx.emit({ kind: 'status.refreshed', entity, status: id, duration: existing.duration });
      return existing;
    case 'stack':
      existing.stacks = Math.min(definition.maxStacks, existing.stacks + stacks);
      existing.duration = Math.max(existing.duration, duration);
      ctx.emit({ kind: 'status.stacked', entity, status: id, stacks: existing.stacks });
      return existing;
    case 'intensify':
      existing.potency += potency;
      existing.duration = Math.max(existing.duration, duration);
      ctx.emit({ kind: 'status.stacked', entity, status: id, stacks: existing.stacks });
      return existing;
  }
}

export function hasStatus(ctx: SimContext, entity: EntityId, id: StatusId): boolean {
  return ctx.world.statusList(entity).some((s) => s.id === id);
}

export function getStatus(ctx: SimContext, entity: EntityId, id: StatusId): ActiveStatus | undefined {
  return ctx.world.statusList(entity).find((s) => s.id === id);
}

export function removeStatus(ctx: SimContext, entity: EntityId, id: StatusId): boolean {
  const list = ctx.world.statusList(entity);
  const index = list.findIndex((s) => s.id === id);
  if (index < 0) return false;
  const [removed] = list.splice(index, 1);
  ctx.emit({ kind: 'status.expired', entity, status: id });
  ctx.statusRegistry.get(id)?.onRemoved?.(ctx, removed!, entity);
  return true;
}

/**
 * Remove a status because something spent it (a combo, a `consume_status`
 * effect). Distinct from expiry so the log tells the player *why* their debuff
 * vanished — the difference between a combo landing and a timer running out.
 */
export function consumeStatus(ctx: SimContext, entity: EntityId, id: StatusId, by: string): ActiveStatus | null {
  const list = ctx.world.statusList(entity);
  const index = list.findIndex((s) => s.id === id);
  if (index < 0) return null;
  const [consumed] = list.splice(index, 1);
  ctx.emit({ kind: 'status.consumed', entity, status: id, by });
  ctx.statusRegistry.get(id)?.onRemoved?.(ctx, consumed!, entity);
  return consumed!;
}

/** Run every `onTurnStart` hook, then apply AP penalties. */
export function runTurnStartStatuses(ctx: SimContext, entity: EntityId): void {
  for (const status of [...ctx.world.statusList(entity)]) {
    if (!ctx.world.isAlive(entity)) return;
    ctx.statusRegistry.get(status.id)?.onTurnStart?.(ctx, status, entity);
  }

  const resources = ctx.world.resources.get(entity);
  if (!resources) return;
  for (const status of ctx.world.statusList(entity)) {
    const penalty = ctx.statusRegistry.get(status.id)?.apPenalty;
    if (penalty) resources.ap = Math.max(0, resources.ap - penalty);
  }
}

/** Run every `onTurnEnd` hook, then decrement durations and expire what ran out. */
export function runTurnEndStatuses(ctx: SimContext, entity: EntityId): void {
  for (const status of [...ctx.world.statusList(entity)]) {
    if (!ctx.world.isAlive(entity)) return;
    ctx.statusRegistry.get(status.id)?.onTurnEnd?.(ctx, status, entity);
  }

  const list = ctx.world.statusList(entity);
  const expired: string[] = [];
  for (const status of list) {
    if (status.duration !== Number.POSITIVE_INFINITY) status.duration -= 1;
    if (status.duration <= 0) expired.push(status.id);
  }
  for (const id of expired) removeStatus(ctx, entity, id as StatusId);
}

/** Whether any active status forbids acting this turn. */
export function isIncapacitated(ctx: SimContext, entity: EntityId): boolean {
  return ctx.world
    .statusList(entity)
    .some((status) => ctx.statusRegistry.get(status.id)?.preventsAction === true);
}

/** Push a packet through every `onIncomingDamage` hook, in status application order. */
export function applyDamageHooks(ctx: SimContext, entity: EntityId, packet: DamagePacket): DamagePacket {
  let current = packet;
  for (const status of [...ctx.world.statusList(entity)]) {
    const hook = ctx.statusRegistry.get(status.id)?.onIncomingDamage;
    if (hook) current = hook(ctx, status, entity, current);
  }
  return current;
}
