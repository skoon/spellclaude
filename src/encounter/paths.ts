import { DIRECTIONS_8 } from '../grid/coords';
import { APOSTATE } from '../grammar/catalog';
import { add, blocksMovement, elevationAt, inBounds, key, tileAt, unitAt } from '../tactics/board';
import type { Coord } from '../tactics/events';
import type { BattleState, Unit } from '../tactics/types';

export function canStepOnto(state: BattleState, from: Coord, to: Coord): boolean {
  const board = state.board;
  if (!inBounds(board, to) || blocksMovement(board, to) || unitAt(state, to)) return false;
  if (tileAt(board, to)?.kind === 'chasm') return false;
  return Math.abs(elevationAt(board, to) - elevationAt(board, from)) <= 1;
}

/**
 * Every tile a unit could Stride to, with the path that gets there.
 * Breadth-first, so each path is a shortest one and ties break in direction order.
 */
export function reachable(state: BattleState, unit: Unit, steps = APOSTATE.strideTiles): Map<string, Coord[]> {
  const out = new Map<string, Coord[]>();
  let frontier: { at: Coord; path: Coord[] }[] = [{ at: { x: unit.x, y: unit.y }, path: [] }];
  const seen = new Set([key(unit)]);

  for (let step = 0; step < steps; step++) {
    const next: { at: Coord; path: Coord[] }[] = [];
    for (const { at, path } of frontier) {
      for (const d of DIRECTIONS_8) {
        const to = add(at, d);
        if (seen.has(key(to)) || !canStepOnto(state, at, to)) continue;
        seen.add(key(to));
        const route = [...path, to];
        out.set(key(to), route);
        next.push({ at: to, path: route });
      }
    }
    frontier = next;
  }
  return out;
}
