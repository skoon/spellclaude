import { chebyshev, directionTowards } from '../grid/coords';
import { previewCast } from '../api/preview';
import { clauseStats } from '../grammar/stats';
import { castSpell } from '../resolution/cast';
import { beginRound, beginTurn, endRound, endTurn, stride } from '../resolution/round';
import { hasSight, livingUnits, unitById } from '../tactics/board';
import type { Ctx } from '../tactics/context';
import type { Coord } from '../tactics/events';
import { hasStatus, tickStatuses } from '../tactics/statuses';
import type { Unit } from '../tactics/types';
import { basicStrike, liftOrphanedRedactions, redact, tickRedactions } from './actions';
import { affectedTiles, damageToOpponents, describeIntent, planIntents, readyState } from './ai';
import { raiseTide } from './tide';
import type { EncounterState, Intent } from './types';

/**
 * The encounter loop (GAME_DESIGN.md §3.3):
 *   Omen → enemies reveal intents → your turn → enemies act in order → round end.
 *
 * Intents are reconciled after every action, yours or theirs, so what the
 * board shows is always what will happen next.
 */

export function startEncounter(ctx: Ctx, encounter: EncounterState): void {
  beginRound(ctx);
  openPlayerTurn(ctx, encounter);
}

/** Call after any player action: re-read every intent against the board, then check for an ending. */
export function afterAction(ctx: Ctx, encounter: EncounterState): void {
  reconcile(ctx, encounter);
  checkOutcome(ctx, encounter);
}

export function endPlayerTurn(ctx: Ctx, encounter: EncounterState): void {
  if (encounter.phase !== 'player') throw new Error(`Cannot end the player turn during the ${encounter.phase} phase`);
  const player = unitById(ctx.state, encounter.player)!;
  endTurn(ctx, player);
  if (player.alive) tickStatuses(ctx, player);
  for (const unit of constructs(ctx, encounter)) tickStatuses(ctx, unit);
  tickRedactions(ctx);

  encounter.phase = 'enemy';
  ctx.emit({ kind: 'phase', phase: 'enemy', round: ctx.state.round });
  const actors = livingUnits(ctx.state).filter((u) => u.ai);
  for (const unit of actors) beginTurn(ctx, unit);
  reconcile(ctx, encounter);

  const queue = [...encounter.intents].sort((a, b) => a.order - b.order);
  const carried: Intent[] = [];
  for (const planned of queue) {
    if (checkOutcome(ctx, encounter)) return;
    const intent = encounter.intents.find((i) => i.unit === planned.unit);
    if (!intent) continue; // cancelled by something earlier this turn
    encounter.intents = encounter.intents.filter((i) => i !== intent);
    const carry = executeIntent(ctx, intent);
    if (carry) carried.push(carry);
    reconcile(ctx, encounter);
  }
  for (const unit of actors) {
    if (!unit.alive) continue;
    endTurn(ctx, unit);
    tickStatuses(ctx, unit);
  }
  if (checkOutcome(ctx, encounter)) return;

  endRound(ctx, { tickStatuses: false });
  beginRound(ctx);
  raiseTide(ctx, encounter);
  encounter.intents = carried;
  reconcile(ctx, encounter);
  if (checkOutcome(ctx, encounter)) return;
  openPlayerTurn(ctx, encounter);
}

function openPlayerTurn(ctx: Ctx, encounter: EncounterState): void {
  encounter.intents = planIntents(ctx.state, encounter.intents);
  for (const intent of encounter.intents) ctx.emit({ kind: 'intent.planned', intent });
  encounter.phase = 'player';
  ctx.emit({ kind: 'phase', phase: 'player', round: ctx.state.round });
  beginTurn(ctx, unitById(ctx.state, encounter.player)!);
  // Your constructs (a Protect ward) share your turn: they burn and stand in terrain like anyone else.
  for (const unit of constructs(ctx, encounter)) beginTurn(ctx, unit);
  checkOutcome(ctx, encounter);
}

/** Units on your side that take no actions of their own. */
const constructs = (ctx: Ctx, encounter: EncounterState): Unit[] =>
  livingUnits(ctx.state).filter((u) => u.team === 'player' && u.id !== encounter.player && !u.ai);

/** Apply the encounter's goal to the board. Returns whether the encounter is over. */
export function checkOutcome(ctx: Ctx, encounter: EncounterState): boolean {
  if (encounter.outcome) return true;
  const verdict = judge(ctx, encounter);
  if (!verdict) return false;
  encounter.outcome = verdict.outcome;
  encounter.phase = 'over';
  encounter.intents = [];
  ctx.emit({ kind: 'encounter.ended', outcome: verdict.outcome, round: ctx.state.round, reason: verdict.reason });
  return true;
}

function judge(ctx: Ctx, encounter: EncounterState): { outcome: 'victory' | 'defeat'; reason: string } | null {
  const { goal } = encounter;
  if (!unitById(ctx.state, encounter.player)?.alive) return { outcome: 'defeat', reason: 'The Apostate falls.' };
  if (goal.kind === 'protect' && !unitById(ctx.state, goal.ward)?.alive) {
    return { outcome: 'defeat', reason: `The ${unitById(ctx.state, goal.ward)?.name ?? 'ward'} is destroyed.` };
  }
  if (!livingUnits(ctx.state).some((u) => u.team === 'hostile')) return { outcome: 'victory', reason: 'Every enemy is routed.' };
  // `round` has already advanced when this is checked at a round's start.
  if (goal.kind === 'survive' && ctx.state.round > goal.rounds) return { outcome: 'victory', reason: `You held out for ${goal.rounds} rounds.` };
  return null;
}

// --- Execution ---

/** Carry out one intent. Returns the intent again if it is a channel that has only just begun. */
export function executeIntent(ctx: Ctx, intent: Intent): Intent | null {
  const unit = unitById(ctx.state, intent.unit);
  if (!unit?.alive) return null;

  if (intent.moveTo && intent.path.length > 0) stride(ctx, unit.id, intent.path);

  const channelled = intent.kind === 'channel' || intent.kind === 'redact';
  if (channelled && !intent.channelStarted) {
    const begun: Intent = { ...intent, channelStarted: true, moveTo: null, path: [], origin: { x: unit.x, y: unit.y } };
    const next = { ...begun, description: describeIntent(ctx.state, begun) };
    ctx.emit({ kind: 'intent.executed', intent: next, outcome: 'channel_started' });
    return next;
  }

  const done = (outcome: 'resolved' | 'lost_target' | 'blocked'): null => {
    ctx.emit({ kind: 'intent.executed', intent, outcome });
    return null;
  };

  switch (intent.kind) {
    case 'wait':
    case 'move':
      return done('resolved');
    case 'basic':
      return done(basicStrike(ctx, unit.id, intent.target!).ok ? 'resolved' : 'blocked');
    case 'strike':
    case 'channel':
      return done(castAt(ctx, unit, intent.slot!, intent.target!) ? 'resolved' : 'blocked');
    case 'lock_on': {
      const quarry = lockOnTarget(ctx, unit, intent);
      if (!quarry) return done('lost_target');
      return done(castAt(ctx, unit, intent.slot!, quarry) ? 'resolved' : 'blocked');
    }
    case 'redact': {
      const result = redact(ctx, unit.id, intent.lockOn!);
      if (result.ok) return done('resolved');
      return done(result.error === 'out_of_reach' || result.error === 'no_target' ? 'lost_target' : 'blocked');
    }
  }
}

function castAt(ctx: Ctx, unit: Unit, slot: string, target: Coord): boolean {
  if (unit.facing) unit.facing = directionTowards(unit, target);
  return castSpell(ctx, unit.id, slot, target).ok;
}

/** A lock-on follows its unit, but only while that unit stays alive, in reach and in sight. */
function lockOnTarget(ctx: Ctx, unit: Unit, intent: Intent): Coord | null {
  const quarry = unitById(ctx.state, intent.lockOn!);
  const slot = unit.spells.find((s) => s.id === intent.slot);
  if (!quarry?.alive || !slot) return null;
  if (chebyshev(unit, quarry) > clauseStats(slot.incantation.primary).reach) return null;
  if (!hasSight(ctx.state.board, unit, quarry)) return null;
  return { x: quarry.x, y: quarry.y };
}

// --- Reconciliation ---

/**
 * The interrupt table (GAME_DESIGN.md §3.4), applied to every standing intent.
 * Tile attacks whose author was displaced re-path from where it now stands —
 * the forecast is redrawn, which is how the player sees a redirected beam.
 */
export function reconcile(ctx: Ctx, encounter: EncounterState): void {
  liftOrphanedRedactions(ctx);
  const kept: Intent[] = [];
  for (const original of encounter.intents) {
    const intent = reconcileOne(ctx, original);
    if (intent) kept.push(forecast(ctx, intent));
  }
  encounter.intents = kept;
}

function reconcileOne(ctx: Ctx, intent: Intent): Intent | null {
  const unit = unitById(ctx.state, intent.unit);
  const cancel = (reason: 'defeated' | 'frozen' | 'shocked' | 'lifted' | 'displaced', detail: string): null => {
    ctx.emit({ kind: 'intent.cancelled', unit: intent.unit, reason, detail });
    return null;
  };
  if (!unit?.alive) return cancel('defeated', `${unit?.name ?? 'Its author'} is down.`);
  if (hasStatus(unit, 'frozen')) return cancel('frozen', `${unit.name} is Frozen.`);

  const channelled = intent.kind === 'channel' || intent.kind === 'redact';
  const displaced = unit.x !== intent.origin.x || unit.y !== intent.origin.y;
  if (channelled && hasStatus(unit, 'shocked')) return cancel('shocked', `${unit.name}'s channel is broken by the shock.`);
  if (channelled && hasStatus(unit, 'lifted')) return cancel('lifted', `${unit.name} is Lifted off its feet.`);
  if (channelled && displaced) return cancel('displaced', `${unit.name} is knocked out of its channel.`);

  let next = intent;
  if (next.moveTo && (hasStatus(unit, 'shocked') || hasStatus(unit, 'rooted') || hasStatus(unit, 'lifted'))) {
    next = dropMove(ctx, unit, next, `${unit.name} can't move.`);
  }
  if (displaced) {
    // Knocked off its plan: it acts from where it landed.
    next = { ...next, origin: { x: unit.x, y: unit.y } };
    if (next.moveTo) next = dropMove(ctx, unit, next, `${unit.name} was knocked out of its approach.`);
    if (next.kind === 'strike' && next.target) {
      ctx.emit({
        kind: 'intent.changed',
        unit: unit.id,
        change: 'redirected',
        detail: `${unit.name} still fires at (${next.target.x},${next.target.y}), now from (${unit.x},${unit.y}).`,
      });
    }
  }
  return next;
}

function dropMove(ctx: Ctx, unit: Unit, intent: Intent, detail: string): Intent {
  ctx.emit({ kind: 'intent.changed', unit: unit.id, change: 'move_cancelled', detail });
  return { ...intent, kind: intent.kind === 'move' ? 'wait' : intent.kind, moveTo: null, path: [] };
}

/** Redraw an intent's warning tiles and damage from the board as it stands. */
export function forecast(ctx: Ctx, intent: Intent): Intent {
  const unit = unitById(ctx.state, intent.unit)!;
  let affected: Coord[] = [];
  let estimatedDamage = 0;

  switch (intent.kind) {
    case 'wait':
    case 'move':
      break;
    case 'basic':
      affected = [intent.target!];
      estimatedDamage = unit.strike;
      break;
    case 'redact': {
      const quarry = unitById(ctx.state, intent.lockOn!);
      affected = quarry?.alive ? [{ x: quarry.x, y: quarry.y }] : [];
      break;
    }
    case 'strike':
    case 'channel':
    case 'lock_on': {
      const quarry = intent.kind === 'lock_on' ? unitById(ctx.state, intent.lockOn!) : null;
      const target = intent.kind === 'lock_on' ? (quarry?.alive ? { x: quarry.x, y: quarry.y } : null) : intent.target;
      if (!target) break;
      const ready = readyState(ctx.state, unit.id, intent.moveTo);
      const preview = previewCast(ready, unit.id, intent.slot!, target);
      if (preview.ok) {
        affected = affectedTiles(preview);
        estimatedDamage = damageToOpponents(ctx.state, unit, preview);
      }
      break;
    }
  }
  const next = { ...intent, affected, estimatedDamage };
  return { ...next, description: describeIntent(ctx.state, next) };
}
