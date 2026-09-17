import { describeIncantation } from '../grammar/describe';
import type { Price } from '../grammar/price';
import { pathKey, type ClausePath } from '../grammar/types';
import { castSpell, planCast } from '../resolution/cast';
import { key } from '../tactics/board';
import { makeCtx } from '../tactics/context';
import type { CastRejection, Coord, ParadoxOutcome, TacticsEvent } from '../tactics/events';
import type { BattleState } from '../tactics/types';
import type { StatusId } from '../grammar/types';

/**
 * Cast previews (GAME_DESIGN.md §2.9 "Guaranteed versus uncertain").
 *
 * The preview does not estimate: it runs the real resolver on a copy of the
 * battle and reports what happened. Everything that resolves now is Certain.
 * Things that depend on the future — a trap waiting to be sprung, a delayed
 * clause, a condition not currently met — are Conditional. Paradox is the only
 * Uncertain element, and its exact odds come with it.
 */

export type Certainty = 'certain' | 'conditional' | 'uncertain' | 'unrecorded';

export interface UnitForecast {
  readonly unit: number;
  readonly damage: number;
  readonly healed: number;
  readonly statuses: readonly StatusId[];
  readonly movedTo: Coord | null;
  readonly dies: boolean;
  /** Your own side — the preview draws these in red. */
  readonly friendly: boolean;
}

export interface TileForecast {
  readonly at: Coord;
  readonly certainty: Certainty;
  readonly terrain: readonly string[];
}

export interface ConditionalNote {
  readonly path: ClausePath;
  readonly certainty: 'conditional';
  readonly text: string;
  readonly tiles: readonly Coord[];
}

export interface ParadoxForecast {
  readonly chance: number;
  readonly outcomes: readonly { readonly outcome: Exclude<ParadoxOutcome, 'none'>; readonly share: number }[];
}

export type CastPreview =
  | { readonly ok: false; readonly reason: CastRejection }
  | {
      readonly ok: true;
      readonly price: Price;
      readonly instability: number;
      readonly strain: number;
      readonly paradox: ParadoxForecast;
      readonly units: readonly UnitForecast[];
      readonly tiles: readonly TileForecast[];
      readonly conditional: readonly ConditionalNote[];
      /** The raw events, for the Arena's step-through. */
      readonly events: readonly TacticsEvent[];
    };

const PARADOX_TABLE = [
  { outcome: 'fizzle', share: 0.4 },
  { outcome: 'misfire', share: 0.3 },
  { outcome: 'surge', share: 0.2 },
  { outcome: 'wild', share: 0.1 },
] as const;

export function previewCast(state: BattleState, casterId: number, slotId: string, target: Coord): CastPreview {
  const copy = structuredClone(state);
  const { ctx, events } = makeCtx(copy);

  const plan = planCast(ctx, casterId, slotId, target);
  if (!plan.ok) return { ok: false, reason: plan.error };
  const casterTeam = plan.value.caster.team;
  const incantation = plan.value.slot.incantation;

  castSpell(ctx, casterId, slotId, target, { forceParadox: 'none' });

  // --- units ---
  const byUnit = new Map<number, { damage: number; healed: number; statuses: StatusId[]; movedTo: Coord | null; dies: boolean }>();
  const entry = (id: number) => {
    let e = byUnit.get(id);
    if (!e) {
      e = { damage: 0, healed: 0, statuses: [], movedTo: null, dies: false };
      byUnit.set(id, e);
    }
    return e;
  };
  for (const event of events) {
    switch (event.kind) {
      case 'damage':
        entry(event.unit).damage += event.amount;
        break;
      case 'healed':
        entry(event.unit).healed += event.amount;
        break;
      case 'status.applied':
        if (!entry(event.unit).statuses.includes(event.status)) entry(event.unit).statuses.push(event.status);
        break;
      case 'displaced':
      case 'moved':
        entry(event.unit).movedTo = event.to;
        break;
      case 'died':
        entry(event.unit).dies = true;
        break;
      default:
        break;
    }
  }
  const units: UnitForecast[] = [...byUnit.entries()].map(([unit, e]) => ({
    unit,
    ...e,
    friendly: state.units.find((u) => u.id === unit)?.team === casterTeam,
  }));

  // --- tiles ---
  const pendingIds = new Set<number>();
  const conditional: ConditionalNote[] = [];
  const described = describeIncantation(incantation);
  const textAt = (path: ClausePath): string => described.clauses.find((c) => pathKey(c.path) === pathKey(path))?.text ?? '';

  for (const event of events) {
    if (event.kind === 'persistent.created' && (event.persistent === 'trap' || event.persistent === 'delayed')) {
      pendingIds.add(event.id);
      const persistent = copy.persistents.find((p) => p.id === event.id);
      const path = persistent?.clause.path ?? [];
      conditional.push({
        path,
        certainty: 'conditional',
        text: event.persistent === 'trap' ? `Waits to be sprung: ${textAt(path)}` : `Resolves later: ${textAt(path)}`,
        tiles: [event.at],
      });
    }
    if (event.kind === 'queue.skipped' && event.reason === 'condition_not_met') {
      if (!conditional.some((c) => pathKey(c.path) === pathKey(event.path))) {
        conditional.push({ path: event.path, certainty: 'conditional', text: `Condition not met right now: ${textAt(event.path)}`, tiles: [] });
      }
    }
  }

  const certainTiles = new Map<string, Coord>();
  for (const event of events) {
    if (event.kind === 'footprint') for (const t of event.tiles) certainTiles.set(key(t), t);
  }
  const conditionalTiles = new Set(conditional.flatMap((c) => c.tiles.map(key)));
  const tiles: TileForecast[] = [...certainTiles.values()].map((at) => {
    const tile = copy.board.tiles[at.y * copy.board.width + at.x];
    return {
      at,
      certainty: conditionalTiles.has(key(at)) ? 'conditional' : 'certain',
      terrain: [tile?.ground?.kind, tile?.air?.kind].filter((k): k is NonNullable<typeof k> => k !== undefined),
    };
  });
  for (const note of conditional) {
    for (const at of note.tiles) {
      if (!certainTiles.has(key(at))) tiles.push({ at, certainty: 'conditional', terrain: [] });
    }
  }

  return {
    ok: true,
    price: plan.value.price,
    instability: plan.value.instability,
    strain: plan.value.strain,
    paradox: { chance: plan.value.paradox, outcomes: plan.value.paradox > 0 ? PARADOX_TABLE : [] },
    units,
    tiles,
    conditional,
    events,
  };
}
