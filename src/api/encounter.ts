import { readingRoomFloods } from '../encounter/content';
import { basicStrike, interact, steady, type ActionRejection } from '../encounter/actions';
import { afterAction, endPlayerTurn, startEncounter } from '../encounter/loop';
import type { EncounterState } from '../encounter/types';
import { generateName } from '../grammar/describe';
import { paradoxChance } from '../grammar/lint';
import { priceUnderLaw } from '../grammar/law';
import type { Price } from '../grammar/price';
import type { Incantation } from '../grammar/types';
import { validateIncantation } from '../grammar/validate';
import { castSpell, containsRedacted, type CastOptions } from '../resolution/cast';
import { hasStatus } from '../tactics/statuses';
import { stride, type StrideRejection } from '../resolution/round';
import { makeCtx, type Ctx } from '../tactics/context';
import type { CastRejection, Coord, TacticsEvent } from '../tactics/events';

/**
 * The encounter API the client drives. Every call takes a state and returns a
 * new one plus the events describing the change — the input is never touched,
 * so the client can keep the previous snapshot for undo-free animation.
 */

export type EncounterRejection = ActionRejection | StrideRejection | CastRejection | 'not_your_turn';

export interface EncounterStep {
  readonly state: EncounterState;
  readonly events: readonly TacticsEvent[];
  /** Why the action was refused; the state is then unchanged. */
  readonly rejection: EncounterRejection | null;
}

export function beginReadingRoom(grimoire: readonly Incantation[], seed?: string): EncounterStep {
  const state = readingRoomFloods(grimoire, seed);
  const { ctx, events } = makeCtx(state.battle);
  startEncounter(ctx, state);
  return { state, events, rejection: null };
}

type Action = (ctx: Ctx, state: EncounterState) => { ok: true } | { ok: false; error: EncounterRejection };

function playerAction(previous: EncounterState, action: Action): EncounterStep {
  if (previous.phase !== 'player') return { state: previous, events: [], rejection: 'not_your_turn' };
  const state = structuredClone(previous);
  const { ctx, events } = makeCtx(state.battle);
  const result = action(ctx, state);
  if (!result.ok) return { state: previous, events: [], rejection: result.error };
  afterAction(ctx, state);
  return { state, events, rejection: null };
}

export const encounterStride = (state: EncounterState, path: readonly Coord[]): EncounterStep =>
  playerAction(state, (ctx, s) => stride(ctx, s.player, path));

export const encounterCast = (state: EncounterState, slotId: string, target: Coord, options: CastOptions = {}): EncounterStep =>
  playerAction(state, (ctx, s) => castSpell(ctx, s.player, slotId, target, options));

export const encounterStrike = (state: EncounterState, target: Coord): EncounterStep =>
  playerAction(state, (ctx, s) => basicStrike(ctx, s.player, target));

export const encounterSteady = (state: EncounterState): EncounterStep => playerAction(state, (ctx, s) => steady(ctx, s.player));

export const encounterInteract = (state: EncounterState, fixtureId: string): EncounterStep =>
  playerAction(state, (ctx, s) => interact(ctx, s, s.player, fixtureId));

export interface SpellStatus {
  readonly slot: string;
  readonly name: string;
  /** What the spell is made of, for its sigil. */
  readonly incantation: Incantation;
  readonly price: Price;
  /** Paradox chance if cast right now, including Flux and repetition strain. */
  readonly paradox: number;
  /** Why it can't be cast this turn, whatever the target; `null` if it can. */
  readonly unavailable: CastRejection | 'not_your_turn' | null;
}

/** The player's grimoire as the action bar shows it. Target-independent: reach and sight are the preview's job. */
export function spellStatuses(state: EncounterState): SpellStatus[] {
  const caster = state.battle.units.find((u) => u.id === state.player)!;
  return caster.spells.map((slot) => {
    const price = priceUnderLaw(slot.incantation, state.battle.law);
    const validation = validateIncantation(slot.incantation);
    const unavailable: SpellStatus['unavailable'] =
      state.phase !== 'player' ? 'not_your_turn'
      : !caster.alive ? 'dead'
      : hasStatus(caster, 'frozen') ? 'frozen'
      : validation.errors.length > 0 ? 'invalid_spell'
      : validation.sealed.length > 0 ? 'sealed'
      : slot.cooldown > 0 ? 'on_cooldown'
      : containsRedacted(slot.incantation, caster) ? 'redacted'
      : caster.ap < price.ap ? 'not_enough_ap'
      : caster.mana < price.mana ? 'not_enough_mana'
      : null;
    return {
      slot: slot.id,
      name: slot.incantation.name ?? generateName(slot.incantation),
      incantation: slot.incantation,
      price,
      paradox: paradoxChance(caster.flux + price.instability + slot.casts, caster.composure),
      unavailable,
    };
  });
}

export type EncounterAction =
  | { readonly kind: 'stride'; readonly path: readonly Coord[] }
  | { readonly kind: 'cast'; readonly slot: string; readonly target: Coord; readonly options?: CastOptions }
  | { readonly kind: 'strike'; readonly target: Coord }
  | { readonly kind: 'steady' }
  | { readonly kind: 'interact'; readonly fixture: string }
  | { readonly kind: 'end_turn' };

/** Every player action through one door, for callers that wrap the encounter (the expedition). */
export function encounterAct(state: EncounterState, action: EncounterAction): EncounterStep {
  switch (action.kind) {
    case 'stride':
      return encounterStride(state, action.path);
    case 'cast':
      return encounterCast(state, action.slot, action.target, action.options);
    case 'strike':
      return encounterStrike(state, action.target);
    case 'steady':
      return encounterSteady(state);
    case 'interact':
      return encounterInteract(state, action.fixture);
    case 'end_turn':
      return encounterEndTurn(state);
  }
}

export function encounterEndTurn(previous: EncounterState): EncounterStep {
  if (previous.phase !== 'player') return { state: previous, events: [], rejection: 'not_your_turn' };
  const state = structuredClone(previous);
  const { ctx, events } = makeCtx(state.battle);
  endPlayerTurn(ctx, state);
  return { state, events, rejection: null };
}
