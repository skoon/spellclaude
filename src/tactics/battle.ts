import { APOSTATE } from '../grammar/catalog';
import type { Direction } from '../grid/coords';
import type { GroundKind, Incantation, SourceId } from '../grammar/types';
import { boardFromAscii } from './board';
import type { AiTier, BattleState, IntentStyle, RedactStyle, Team, Unit, UnitKind } from './types';

export function createBattle(map: readonly string[], seed: string, elevation?: readonly string[]): BattleState {
  return {
    board: boardFromAscii(map, elevation),
    units: [],
    round: 1,
    seed,
    nextUnitId: 1,
    nextCause: 1,
    nextPersistentId: 1,
    persistents: [],
    causes: {},
    law: null,
  };
}

export interface UnitSpec {
  readonly name: string;
  readonly glyph?: string;
  readonly team: Team;
  readonly kind?: UnitKind;
  readonly x: number;
  readonly y: number;
  readonly maxHp?: number;
  readonly apMax?: number;
  readonly manaMax?: number;
  readonly composure?: number;
  readonly anchored?: boolean;
  readonly resist?: SourceId[];
  readonly spells?: readonly Incantation[];
  readonly strike?: number;
  readonly ai?: AiTier | null;
  readonly intentStyles?: Record<string, IntentStyle>;
  readonly facing?: Direction | null;
  readonly deathGround?: GroundKind | null;
  readonly redacts?: RedactStyle | null;
}

/** Add a unit. Unspecified stats default to the Apostate baseline. */
export function addUnit(state: BattleState, spec: UnitSpec): Unit {
  const unit: Unit = {
    id: state.nextUnitId++,
    name: spec.name,
    glyph: spec.glyph ?? spec.name[0]!.toLowerCase(),
    team: spec.team,
    kind: spec.kind ?? (spec.team === 'player' ? 'apostate' : 'enemy'),
    x: spec.x,
    y: spec.y,
    alive: true,
    hp: spec.maxHp ?? APOSTATE.maxHp,
    maxHp: spec.maxHp ?? APOSTATE.maxHp,
    ap: spec.apMax ?? APOSTATE.ap,
    apMax: spec.apMax ?? APOSTATE.ap,
    mana: spec.manaMax ?? APOSTATE.mana,
    manaMax: spec.manaMax ?? APOSTATE.mana,
    manaRegen: APOSTATE.manaRegen,
    flux: 0,
    composure: spec.composure ?? APOSTATE.composure,
    fluxDecay: APOSTATE.fluxDecay,
    statuses: {},
    anchored: spec.anchored ?? false,
    resist: spec.resist ?? [],
    spells: (spec.spells ?? []).map((incantation, index) => ({ id: `s${index}`, incantation, cooldown: 0, casts: 0 })),
    strike: spec.strike ?? APOSTATE.basicStrike,
    ai: spec.ai ?? null,
    intentStyles: spec.intentStyles ?? {},
    facing: spec.facing ?? null,
    deathGround: spec.deathGround ?? null,
    redacts: spec.redacts ?? null,
    redactions: [],
  };
  state.units.push(unit);
  return unit;
}
