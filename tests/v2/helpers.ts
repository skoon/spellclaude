import type { Incantation } from '../../src/grammar/types';
import { addUnit, createBattle, type UnitSpec } from '../../src/tactics/battle';
import { makeCtx, type Ctx } from '../../src/tactics/context';
import type { TacticsEvent, TacticsEventKind } from '../../src/tactics/events';
import type { BattleState, Unit } from '../../src/tactics/types';

/** A walled 10×8 room. */
export const ROOM = [
  '##########',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '##########',
];

export interface Arena {
  readonly state: BattleState;
  readonly ctx: Ctx;
  readonly events: TacticsEvent[];
  readonly me: Unit;
  readonly foe: (x: number, y: number, extra?: Partial<UnitSpec>) => Unit;
  readonly ally: (x: number, y: number, extra?: Partial<UnitSpec>) => Unit;
  /** Events since the last `mark()`. */
  readonly since: () => TacticsEvent[];
  readonly mark: () => void;
}

export function arena(options: { map?: readonly string[]; elevation?: readonly string[]; spells?: Incantation[]; at?: { x: number; y: number }; seed?: string } = {}): Arena {
  const state = createBattle(options.map ?? ROOM, options.seed ?? 'test', options.elevation);
  const me = addUnit(state, { name: 'Apostate', glyph: '@', team: 'player', x: options.at?.x ?? 1, y: options.at?.y ?? 3, spells: options.spells ?? [] });
  const { ctx, events } = makeCtx(state);
  let markAt = 0;
  return {
    state,
    ctx,
    events,
    me,
    foe: (x, y, extra = {}) => addUnit(state, { name: `Foe${x}${y}`, team: 'hostile', x, y, maxHp: 40, ...extra }),
    ally: (x, y, extra = {}) => addUnit(state, { name: `Ally${x}${y}`, team: 'player', kind: 'construct', x, y, maxHp: 40, ...extra }),
    since: () => events.slice(markAt),
    mark: () => {
      markAt = events.length;
    },
  };
}

export function only<K extends TacticsEventKind>(events: readonly TacticsEvent[], kind: K): Extract<TacticsEvent, { kind: K }>[] {
  return events.filter((e): e is Extract<TacticsEvent, { kind: K }> => e.kind === kind);
}

export function hpLost(events: readonly TacticsEvent[], unit: Unit): number {
  return only(events, 'damage')
    .filter((e) => e.unit === unit.id)
    .reduce((sum, e) => sum + e.amount, 0);
}

export const pathsBegun = (events: readonly TacticsEvent[]): string[] =>
  only(events, 'clause.begun').map((e) => (e.path.length === 0 ? 'primary' : e.path.join('.')));
