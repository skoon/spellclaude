import type { EntityId } from '../core/ids';
import { chebyshev, type Coord } from '../grid/coords';
import type { PendingEffect, PendingKind, SimContext } from '../sim/context';
import { isLegalVictim } from './elementalHit';
import { resolveEffect, type EffectScope } from './effects';
import { fireTrigger } from './triggers';

export interface ScheduleRequest {
  readonly kind: PendingKind;
  readonly at: Coord;
  readonly fireOnRound: number;
  readonly remaining: number;
  readonly triggerRadius: number;
  readonly effect: PendingEffect['effect'];
  readonly source: EntityId;
  readonly spell: PendingEffect['spell'];
  readonly label: string;
}

/** Park an effect on the board for a later round: a mine, a delayed payload, a zone. */
export function schedulePending(ctx: SimContext, request: ScheduleRequest): PendingEffect {
  const pending: PendingEffect = { id: ctx.nextEffectId(), ...request };
  ctx.pending.push(pending);
  ctx.emit({
    kind: 'effect.scheduled',
    id: pending.id,
    at: pending.at,
    round: pending.fireOnRound,
    label: pending.label,
  });
  return pending;
}

function scopeFor(ctx: SimContext, pending: PendingEffect): EffectScope | null {
  const spell = ctx.spell(pending.spell);
  if (!spell) return null;
  return {
    caster: pending.source,
    spell,
    at: pending.at,
    target: ctx.world.entityAt(pending.at),
  };
}

/** Run a pending effect's payload plus its `on_expire` triggers. */
export function detonatePending(ctx: SimContext, pending: PendingEffect): void {
  const scope = scopeFor(ctx, pending);
  if (!scope) return;
  ctx.emit({ kind: 'effect.triggered', id: pending.id, at: pending.at, label: pending.label });
  resolveEffect(ctx, pending.effect, scope);
  fireTrigger(ctx, 'on_expire', scope);
}

function remove(ctx: SimContext, pending: PendingEffect): void {
  const index = ctx.pending.indexOf(pending);
  if (index >= 0) ctx.pending.splice(index, 1);
}

/**
 * Round-start upkeep for everything parked on the board.
 *
 * Mines and delayed payloads fire once and are removed; zones fire every round
 * until their life runs out.
 *
 * Every path here retires the effect *before* resolving it. A mine whose
 * payload moves people (gravity pull) re-enters `checkProximityTriggers` from
 * inside its own detonation, and if it were still on the pending list it would
 * detonate again — and again — for as long as it kept dragging bodies across
 * its own trigger radius.
 */
export function tickPendingEffects(ctx: SimContext): void {
  for (const pending of [...ctx.pending]) {
    if (ctx.round < pending.fireOnRound) continue;
    // A re-entrant trigger may already have consumed this one.
    if (!ctx.pending.includes(pending)) continue;

    if (pending.kind === 'zone') {
      pending.remaining -= 1;
      pending.fireOnRound = ctx.round + 1;
      if (pending.remaining <= 0) remove(ctx, pending);
      detonatePending(ctx, pending);
      continue;
    }

    remove(ctx, pending);
    detonatePending(ctx, pending);
  }
}

/**
 * Proximity detonation for armed mines.
 *
 * Wired to the `entity.moved` event rather than called from the movement code:
 * that keeps `movement.ts` from having to know mines exist, and means any
 * future source of movement triggers them automatically.
 */
export function checkProximityTriggers(ctx: SimContext, entity: EntityId, at: Coord): void {
  for (const pending of [...ctx.pending]) {
    if (pending.kind !== 'mine') continue;
    // Not armed yet — walking over a mine the turn it is placed is safe.
    if (ctx.round < pending.fireOnRound) continue;
    if (chebyshev(at, pending.at) > pending.triggerRadius) continue;

    const spell = ctx.spell(pending.spell);
    if (!spell) continue;
    if (!isLegalVictim(ctx, { caster: pending.source, friendlyFire: spell.friendlyFire }, entity)) continue;

    // Retire before resolving — see `tickPendingEffects`.
    remove(ctx, pending);
    detonatePending(ctx, pending);
  }
}

/** Subscribe proximity detonation to movement. Returns an unsubscribe function. */
export function installProximityTriggers(ctx: SimContext): () => void {
  return ctx.bus.on('entity.moved', (event) => {
    checkProximityTriggers(ctx, event.entity, event.to);
  });
}
