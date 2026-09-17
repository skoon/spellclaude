import type { Incantation } from '../grammar/types';
import type { ClausePath } from '../grammar/types';
import { castSpell } from '../resolution/cast';
import { beginRound, endRound } from '../resolution/round';
import { addUnit, createBattle } from '../tactics/battle';
import { makeCtx } from '../tactics/context';
import type { Coord, ResolutionStep, TacticsEvent } from '../tactics/events';
import { applyStatus } from '../tactics/statuses';
import { setGround } from '../tactics/terrain';
import type { BattleState } from '../tactics/types';

/**
 * The Testing Arena (GAME_DESIGN.md §8.3): a free, consequence-free board for
 * trying a spell. Casting here uses the real resolver; resources are refilled
 * and cooldowns cleared before every cast so the player is only ever testing
 * the spell, never managing a turn.
 */

export type ArenaPresetId = 'cluster' | 'wet_line' | 'frozen_target';

export interface ArenaPreset {
  readonly id: ArenaPresetId;
  readonly name: string;
  readonly summary: string;
  /** A sensible first target to aim at. */
  readonly suggestedTarget: Coord;
}

export const ARENA_PRESETS: readonly ArenaPreset[] = [
  { id: 'cluster', name: 'Cluster', summary: 'Five dummies packed into a cross.', suggestedTarget: { x: 6, y: 4 } },
  { id: 'wet_line', name: 'Wet line', summary: 'A row of dummies standing in a flooded channel.', suggestedTarget: { x: 5, y: 4 } },
  { id: 'frozen_target', name: 'Frozen target', summary: 'One Frozen dummy with another behind it.', suggestedTarget: { x: 5, y: 4 } },
];

const ARENA_MAP = [
  '###########',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '###########',
];

export const ARENA_CASTER_ID = 1;

export function createArena(preset: ArenaPresetId, spell: Incantation): BattleState {
  const state = createBattle(ARENA_MAP, `arena:${preset}`);
  addUnit(state, { name: 'You', glyph: '@', team: 'player', x: 2, y: 4, spells: [spell] });
  const { ctx } = makeCtx(state);
  const dummy = (x: number, y: number, name = 'Dummy') => addUnit(state, { name, glyph: 'd', team: 'hostile', kind: 'dummy', x, y, maxHp: 30 });

  switch (preset) {
    case 'cluster':
      for (const [x, y] of [[6, 3], [6, 4], [6, 5], [7, 4], [5, 4]] as const) dummy(x, y);
      break;
    case 'wet_line':
      for (let x = 4; x <= 8; x++) setGround(ctx, { x, y: 4 }, 'puddle', null);
      for (const x of [5, 7, 8]) applyStatus(ctx, dummy(x, 4), 'wet');
      break;
    case 'frozen_target':
      applyStatus(ctx, dummy(5, 4, 'Frozen dummy'), 'frozen');
      dummy(7, 4);
      break;
  }
  return state;
}

/** Replace the spell under test, keeping the board as it is. */
export function withSpell(state: BattleState, spell: Incantation): BattleState {
  const next = structuredClone(state);
  const caster = next.units.find((u) => u.id === ARENA_CASTER_ID)!;
  caster.spells = [{ id: 's0', incantation: spell, cooldown: 0, casts: 0 }];
  return next;
}

export interface ArenaCast {
  readonly state: BattleState;
  readonly events: readonly TacticsEvent[];
  readonly steps: readonly ResolutionFrame[];
}

/** One frame of step-through: a single step of a single clause, with what happened during it. */
export interface ResolutionFrame {
  readonly path: ClausePath;
  readonly generation: number;
  readonly step: ResolutionStep | 'setup';
  readonly events: readonly TacticsEvent[];
}

/**
 * The arena board with the caster's AP, mana, Flux and cooldowns reset — the
 * state every arena cast starts from. Previews must use it too, or they would
 * report "on cooldown" for a cast the arena would happily make.
 */
export function arenaReady(state: BattleState): BattleState {
  const next = structuredClone(state);
  const caster = next.units.find((u) => u.id === ARENA_CASTER_ID)!;
  caster.ap = caster.apMax;
  caster.mana = caster.manaMax;
  caster.flux = 0;
  for (const slot of caster.spells) {
    slot.cooldown = 0;
    slot.casts = 0;
  }
  return next;
}

/**
 * Cast in the arena. Paradox is disabled — the arena tests what a spell does,
 * and the Folio already states the odds of it doing something else.
 */
export function arenaCast(state: BattleState, target: Coord): ArenaCast {
  const next = arenaReady(state);
  const { ctx, events } = makeCtx(next);
  castSpell(ctx, ARENA_CASTER_ID, 's0', target, { forceParadox: 'none' });
  return { state: next, events, steps: frames(events) };
}

/** Advance the arena a round, so zones tick, delays fire and terrain spreads. */
export function arenaNextRound(state: BattleState): ArenaCast {
  const next = structuredClone(state);
  const { ctx, events } = makeCtx(next);
  endRound(ctx);
  beginRound(ctx);
  return { state: next, events, steps: frames(events) };
}

export function frames(events: readonly TacticsEvent[]): ResolutionFrame[] {
  const out: ResolutionFrame[] = [];
  let generation = 0;
  let current: { path: ClausePath; generation: number; step: ResolutionFrame['step']; events: TacticsEvent[] } = {
    path: [],
    generation: 0,
    step: 'setup',
    events: [],
  };

  for (const event of events) {
    if (event.kind === 'clause.resolving') {
      // Each clause opens with its own setup frame, so what it spends is filed under it.
      if (current.step !== 'setup' || current.events.length > 0) out.push(current);
      generation = event.generation;
      current = { path: event.path, generation, step: 'setup', events: [] };
      continue;
    }
    if (event.kind === 'step') {
      if (current.step !== 'setup' || current.events.length > 0) out.push(current);
      current = { path: event.path, generation, step: event.step, events: [] };
      continue;
    }
    current.events.push(event);
  }
  if (current.step !== 'setup' || current.events.length > 0) out.push(current);
  return out;
}
