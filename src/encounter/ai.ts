import { chebyshev } from '../grid/coords';
import { previewCast, type CastPreview } from '../api/preview';
import { clauseStats } from '../grammar/stats';
import type { StatusId } from '../grammar/types';
import { hasSight, key, livingUnits, tileAt, unitById } from '../tactics/board';
import type { Coord } from '../tactics/events';
import { hasStatus } from '../tactics/statuses';
import type { BattleState, Unit } from '../tactics/types';
import { REDACT_REACH, redactionFor } from './actions';
import { reachable } from './paths';
import type { Intent, IntentKind } from './types';

/**
 * Enemy planning (GAME_DESIGN.md §4 "Enemy AI").
 *
 * Every option — wait, move, act, move-then-act — is forecast and scored.
 * Spells are forecast with `previewCast`, the same function that draws the
 * player's preview, so an intent shows exactly what its author believes will
 * happen. Mindless units skip all that: nearest enemy, shortest path, hit it.
 */

const SETUP_VALUE: Partial<Record<StatusId, number>> = { frozen: 0.3, burning: 0.1, chill: 0.1, shocked: 0.1 };
const WET_WITH_LIGHTNING = 0.25;
const REDACT_VALUE = 0.35;
const HAZARD_PENALTY = 0.3;
const APPROACH_VALUE = 0.05;
const WAIT_VALUE = 0.01;

export const opponentsOf = (state: BattleState, unit: Unit): Unit[] => livingUnits(state).filter((u) => u.team !== unit.team);

const canMove = (unit: Unit): boolean =>
  !hasStatus(unit, 'frozen') && !hasStatus(unit, 'rooted') && !hasStatus(unit, 'shocked') && !hasStatus(unit, 'lifted');

/**
 * The battle as this unit will find it at the start of its turn: AP refilled
 * and cooldowns one lower — then, if it moves first, standing at its
 * destination with one AP spent.
 */
export function readyState(state: BattleState, unitId: number, moveTo: Coord | null): BattleState {
  const copy = structuredClone(state);
  const unit = unitById(copy, unitId)!;
  unit.ap = unit.apMax;
  for (const slot of unit.spells) slot.cooldown = Math.max(0, slot.cooldown - 1);
  if (moveTo) {
    unit.x = moveTo.x;
    unit.y = moveTo.y;
    unit.ap -= 1;
  }
  return copy;
}

interface Option {
  kind: IntentKind;
  slot: string | null;
  moveTo: Coord | null;
  path: Coord[];
  target: Coord | null;
  lockOn: number | null;
  affected: Coord[];
  estimatedDamage: number;
  score: number;
  /** `unit:status` setups this option lands, so a second planner doesn't queue the same one. */
  setups: string[];
}

/** What earlier planners this round have already spoken for. */
interface Claims {
  readonly tiles: Set<string>;
  readonly setups: Set<string>;
}

/** Plan one intent per living AI unit, numbered in roster order. Channels already under way are kept. */
export function planIntents(state: BattleState, kept: readonly Intent[]): Intent[] {
  const intents: Intent[] = [];
  const claims: Claims = { tiles: new Set(), setups: new Set() };
  for (const unit of livingUnits(state)) {
    if (!unit.ai || hasStatus(unit, 'frozen')) continue;
    const ongoing = kept.find((i) => i.unit === unit.id && i.channelStarted);
    let intent = ongoing;
    if (!intent) {
      const option = unit.ai === 'mindless' ? planMindless(state, unit, claims) : planCunning(state, unit, claims);
      if (option.moveTo) claims.tiles.add(key(option.moveTo));
      for (const setup of option.setups) claims.setups.add(setup);
      intent = toIntent(state, unit, option);
    }
    intents.push({ ...intent, order: intents.length + 1 });
  }
  return intents;
}

function toIntent(state: BattleState, unit: Unit, option: Option): Intent {
  const intent: Intent = {
    unit: unit.id,
    order: 0,
    kind: option.kind,
    slot: option.slot,
    origin: { x: unit.x, y: unit.y },
    moveTo: option.moveTo,
    path: option.path,
    target: option.target,
    lockOn: option.lockOn,
    affected: option.affected,
    estimatedDamage: option.estimatedDamage,
    channelStarted: false,
    description: '',
  };
  return { ...intent, description: describeIntent(state, intent) };
}

export function describeIntent(state: BattleState, intent: Intent): string {
  const unit = unitById(state, intent.unit)!;
  const at = (c: Coord | null): string => (c ? `(${c.x},${c.y})` : '');
  const move = intent.moveTo ? `moves to ${at(intent.moveTo)}, then ` : '';
  const spell = unit.spells.find((s) => s.id === intent.slot)?.incantation.name ?? '';
  const lockName = intent.lockOn === null ? '' : (unitById(state, intent.lockOn)?.name ?? '');
  switch (intent.kind) {
    case 'wait':
      return `${unit.name} waits.`;
    case 'move':
      return `${unit.name} moves to ${at(intent.moveTo)}.`;
    case 'basic':
      return `${unit.name} ${move}strikes ${at(intent.target)}.`;
    case 'strike':
      return `${unit.name} ${move}casts ${spell} at ${at(intent.target)}.`;
    case 'lock_on':
      return `${unit.name} ${move}casts ${spell} at ${lockName}, wherever they go.`;
    case 'channel':
      return `${unit.name} ${move}channels ${spell} at ${at(intent.target)}${intent.channelStarted ? ' — it lands this turn' : ''}.`;
    case 'redact':
      return `${unit.name} ${move}channels Redact at ${lockName}${intent.channelStarted ? ' — it lands this turn' : ''}.`;
  }
}

// --- Mindless ---

function planMindless(state: BattleState, unit: Unit, claims: Claims): Option {
  const target = nearest(unit, opponentsOf(state, unit));
  if (!target) return waitOption();
  if (chebyshev(unit, target) === 1) return basicOption(unit, null, [], target);
  if (!canMove(unit) || unit.apMax < 1) return waitOption();

  let best: { at: Coord; path: Coord[] } | null = null;
  for (const [tile, path] of reachable(state, unit)) {
    if (claims.tiles.has(tile)) continue;
    const at = path[path.length - 1]!;
    if (!best || chebyshev(at, target) < chebyshev(best.at, target)) best = { at, path };
  }
  if (!best || chebyshev(best.at, target) >= chebyshev(unit, target)) return waitOption();
  if (chebyshev(best.at, target) === 1 && unit.apMax >= 2) return basicOption(unit, best.at, best.path, target);
  return { ...waitOption(), kind: 'move', moveTo: best.at, path: best.path };
}

// --- Cunning ---

function planCunning(state: BattleState, unit: Unit, claims: Claims): Option {
  let best: Option = waitOption();
  const consider = (option: Option): void => {
    if (option.score > best.score) best = option;
  };

  const destinations: { at: Coord | null; path: Coord[] }[] = [{ at: null, path: [] }];
  if (canMove(unit) && unit.apMax >= 1) {
    for (const [tile, path] of reachable(state, unit)) {
      if (!claims.tiles.has(tile)) destinations.push({ at: path[path.length - 1]!, path });
    }
  }
  const opponents = opponentsOf(state, unit);
  const distance = (from: Coord): number => Math.min(...opponents.map((o) => chebyshev(from, o)));

  for (const { at, path } of destinations) {
    const hazard = at && isHazard(state, at) ? HAZARD_PENALTY : 0;
    const from = at ?? unit;
    if (at) {
      const approach = APPROACH_VALUE * (distance(unit) - distance(at));
      consider({ ...waitOption(), kind: 'move', moveTo: at, path, score: approach - hazard });
    }
    const apLeft = unit.apMax - (at ? 1 : 0);
    if (apLeft < 1) continue;

    for (const foe of opponents) {
      if (chebyshev(from, foe) === 1) {
        const option = basicOption(unit, at, path, foe);
        consider({ ...option, score: damageValue(foe, unit.strike) - hazard });
      }
      if (redactionFor(unit, foe) && chebyshev(from, foe) <= REDACT_REACH && hasSight(state.board, from, foe)) {
        consider({ kind: 'redact', slot: null, moveTo: at, path, target: null, lockOn: foe.id, affected: [{ x: foe.x, y: foe.y }], estimatedDamage: 0, score: REDACT_VALUE - hazard, setups: [] });
      }
    }

    const ready = unit.spells.length > 0 ? readyState(state, unit.id, at) : null;
    for (const slot of unit.spells) {
      const reach = clauseStats(slot.incantation.primary).reach;
      for (const foe of opponents) {
        if (chebyshev(from, foe) > reach) continue;
        const preview = previewCast(ready!, unit.id, slot.id, foe);
        if (!preview.ok) continue;
        const style = unit.intentStyles[slot.id] ?? 'strike';
        const scored = scorePreview(state, unit, preview, claims.setups);
        consider({
          kind: style,
          slot: slot.id,
          moveTo: at,
          path,
          target: { x: foe.x, y: foe.y },
          lockOn: style === 'lock_on' ? foe.id : null,
          affected: affectedTiles(preview),
          estimatedDamage: damageToOpponents(state, unit, preview),
          score: scored.score - hazard,
          setups: scored.setups,
        });
      }
    }
  }
  return best;
}

function isHazard(state: BattleState, at: Coord): boolean {
  const kind = tileAt(state.board, at)?.ground?.kind;
  return kind === 'flames' || kind === 'charged';
}

function damageValue(target: Unit, damage: number): number {
  const dealt = Math.min(damage, target.hp);
  return 0.6 * (dealt / Math.max(1, target.hp)) + (dealt >= target.hp ? 0.5 : 0);
}

/** Damage as a share of what each unit has left, kills, and setups for allies — minus what it costs its own side. */
export function scorePreview(
  state: BattleState,
  caster: Unit,
  preview: Extract<CastPreview, { ok: true }>,
  claimed: ReadonlySet<string> = new Set(),
): { score: number; setups: string[] } {
  const alliesHaveLightning = livingUnits(state).some(
    (u) => u.team === caster.team && u.spells.some((s) => s.incantation.primary.source === 'lightning'),
  );
  let score = 0;
  const setups: string[] = [];
  for (const forecast of preview.units) {
    const unit = unitById(state, forecast.unit);
    if (!unit) continue;
    const share = Math.min(forecast.damage, unit.hp) / Math.max(1, unit.hp);
    if (forecast.friendly) {
      score -= 0.8 * share + (forecast.dies ? 0.6 : 0);
      continue;
    }
    score += 0.6 * share + (forecast.dies ? 0.5 : 0);
    for (const status of forecast.statuses) {
      const setup = `${unit.id}:${status}`;
      if (hasStatus(unit, status) || claimed.has(setup)) continue;
      const value = status === 'wet' ? (alliesHaveLightning ? WET_WITH_LIGHTNING : 0) : (SETUP_VALUE[status] ?? 0);
      if (value > 0) setups.push(setup);
      score += value;
    }
  }
  return { score, setups };
}

export function damageToOpponents(state: BattleState, caster: Unit, preview: Extract<CastPreview, { ok: true }>): number {
  return preview.units.filter((f) => unitById(state, f.unit)?.team !== caster.team).reduce((sum, f) => sum + f.damage, 0);
}

export const affectedTiles = (preview: Extract<CastPreview, { ok: true }>): Coord[] =>
  preview.tiles.filter((t) => t.certainty === 'certain').map((t) => t.at);

function nearest(unit: Unit, candidates: readonly Unit[]): Unit | null {
  let best: Unit | null = null;
  for (const c of candidates) {
    if (!best || chebyshev(unit, c) < chebyshev(unit, best)) best = c;
  }
  return best;
}

function waitOption(): Option {
  return { kind: 'wait', slot: null, moveTo: null, path: [], target: null, lockOn: null, affected: [], estimatedDamage: 0, score: WAIT_VALUE, setups: [] };
}

function basicOption(unit: Unit, moveTo: Coord | null, path: Coord[], foe: Unit): Option {
  const target = { x: foe.x, y: foe.y };
  return { kind: 'basic', slot: null, moveTo, path, target, lockOn: null, affected: [target], estimatedDamage: unit.strike, score: 0, setups: [] };
}

