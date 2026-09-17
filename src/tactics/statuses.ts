import type { StatusId } from '../grammar/types';
import type { Ctx } from './context';
import type { StatusState, Unit } from './types';

/**
 * Status rules (GAME_DESIGN.md §2.3). Statuses are binary except the two
 * escalators, Chill (→ Frozen at 2) and Rot (to 5).
 */
export interface StatusDef {
  readonly id: StatusId;
  /** Rounds; `null` lasts until consumed. */
  readonly duration: number | null;
  readonly maxStacks: number;
}

export const STATUS_DEFS: Readonly<Record<StatusId, StatusDef>> = {
  burning: { id: 'burning', duration: 2, maxStacks: 1 },
  chill: { id: 'chill', duration: 2, maxStacks: 2 },
  frozen: { id: 'frozen', duration: 1, maxStacks: 1 },
  shocked: { id: 'shocked', duration: 1, maxStacks: 1 },
  staggered: { id: 'staggered', duration: null, maxStacks: 1 },
  wet: { id: 'wet', duration: 2, maxStacks: 1 },
  rooted: { id: 'rooted', duration: 1, maxStacks: 1 },
  rot: { id: 'rot', duration: null, maxStacks: 5 },
  exposed: { id: 'exposed', duration: 2, maxStacks: 1 },
  blinded: { id: 'blinded', duration: 1, maxStacks: 1 },
  lifted: { id: 'lifted', duration: 1, maxStacks: 1 },
  slowed: { id: 'slowed', duration: 1, maxStacks: 1 },
  mending: { id: 'mending', duration: 2, maxStacks: 1 },
  shrouded: { id: 'shrouded', duration: 2, maxStacks: 1 },
  hastened: { id: 'hastened', duration: 1, maxStacks: 1 },
};

export const hasStatus = (unit: Unit, id: StatusId): boolean => unit.statuses[id] !== undefined;

export function removeStatus(ctx: Ctx, unit: Unit, id: StatusId, reason: 'expired' | 'consumed' | 'cleansed' | 'escalated' | 'displaced'): boolean {
  if (!unit.statuses[id]) return false;
  delete unit.statuses[id];
  ctx.emit({ kind: 'status.removed', unit: unit.id, status: id, reason });
  return true;
}

/**
 * Apply a status and run its immediate interactions.
 *
 * The interactions here are the ones that happen *on the unit* regardless of
 * what cast them: water puts out fire, fire thaws ice, a wet body freezes solid
 * the moment frost touches it.
 */
export function applyStatus(ctx: Ctx, unit: Unit, id: StatusId): void {
  if (!unit.alive) return;
  const def = STATUS_DEFS[id];

  switch (id) {
    case 'wet':
      removeStatus(ctx, unit, 'burning', 'cleansed');
      break;
    case 'burning':
      if (hasStatus(unit, 'wet')) {
        // Fire on a wet body steams off the water instead of catching.
        removeStatus(ctx, unit, 'wet', 'cleansed');
        return;
      }
      removeStatus(ctx, unit, 'chill', 'cleansed');
      removeStatus(ctx, unit, 'frozen', 'cleansed');
      break;
    case 'chill':
      if (hasStatus(unit, 'frozen')) return;
      if (hasStatus(unit, 'wet')) {
        removeStatus(ctx, unit, 'wet', 'escalated');
        removeStatus(ctx, unit, 'chill', 'escalated');
        applyStatus(ctx, unit, 'frozen');
        return;
      }
      break;
    default:
      break;
  }

  const existing: StatusState | undefined = unit.statuses[id];
  if (existing) {
    existing.stacks = Math.min(def.maxStacks, existing.stacks + 1);
    existing.remaining = def.duration;
  } else {
    unit.statuses[id] = { remaining: def.duration, stacks: 1 };
  }
  ctx.emit({ kind: 'status.applied', unit: unit.id, status: id, stacks: unit.statuses[id]!.stacks });

  if (id === 'chill' && unit.statuses.chill!.stacks >= 2) {
    removeStatus(ctx, unit, 'chill', 'escalated');
    applyStatus(ctx, unit, 'frozen');
  }
}

/** Round end: count durations down and expire what ran out. */
export function tickStatuses(ctx: Ctx, unit: Unit): void {
  for (const id of Object.keys(unit.statuses) as StatusId[]) {
    const state = unit.statuses[id]!;
    if (state.remaining === null) continue;
    state.remaining -= 1;
    if (state.remaining <= 0) removeStatus(ctx, unit, id, 'expired');
  }
}
