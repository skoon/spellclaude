import { coordFromKey, coordKey, type Coord } from './coords';
import type { Grid } from './grid';

export interface PathOptions {
  /** Extra blocking test, normally "is a unit standing here". Start tile is exempt. */
  readonly isOccupied?: (c: Coord) => boolean;
  /** Largest elevation band a unit can step up or down in one move. */
  readonly maxClimb?: number;
  /** Per-tile cost override; return `null` to make the tile impassable. */
  readonly tileCost?: (c: Coord) => number | null;
}

export interface ReachableTile {
  readonly coord: Coord;
  readonly cost: number;
}

/** Whether a unit may step from `from` to the adjacent tile `to`. */
export function canStep(grid: Grid, from: Coord, to: Coord, options: PathOptions = {}): boolean {
  if (!grid.inBounds(to)) return false;
  if (grid.blocksMove(to)) return false;
  if (options.isOccupied?.(to)) return false;
  const maxClimb = options.maxClimb ?? 1;
  return Math.abs(grid.elevationAt(to) - grid.elevationAt(from)) <= maxClimb;
}

/**
 * Uniform-cost search over the movement budget.
 *
 * Dijkstra rather than A* on purpose: the AI needs the whole reachable set to
 * score positions, not a single path, and at tactical board sizes the full
 * flood is cheaper than running A* once per candidate tile.
 */
export function reachableTiles(grid: Grid, start: Coord, budget: number, options: PathOptions = {}): Map<string, ReachableTile> {
  const best = new Map<string, ReachableTile>();
  const cameFrom = new Map<string, number>();
  best.set(coordKey(start), { coord: start, cost: 0 });
  cameFrom.set(coordKey(start), 0);

  let frontier: Coord[] = [start];
  while (frontier.length > 0) {
    const next: Coord[] = [];
    for (const current of frontier) {
      const currentCost = best.get(coordKey(current))!.cost;
      for (const neighbor of grid.topology.neighbors(current)) {
        if (!canStep(grid, current, neighbor, options)) continue;
        const step = options.tileCost?.(neighbor) ?? 1;
        if (step === null) continue;
        const cost = currentCost + step;
        if (cost > budget) continue;
        const key = coordKey(neighbor);
        const existing = best.get(key);
        if (existing && existing.cost <= cost) continue;
        best.set(key, { coord: neighbor, cost });
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return best;
}

/** Shortest step-by-step path, excluding `start`. Empty when unreachable. */
export function findPath(grid: Grid, start: Coord, goal: Coord, budget: number, options: PathOptions = {}): Coord[] {
  const goalKey = coordKey(goal);
  const startKey = coordKey(start);
  if (goalKey === startKey) return [];

  const cost = new Map<string, number>([[startKey, 0]]);
  const parent = new Map<string, string>();

  let frontier: Coord[] = [start];
  while (frontier.length > 0) {
    const next: Coord[] = [];
    for (const current of frontier) {
      const currentKey = coordKey(current);
      const currentCost = cost.get(currentKey)!;
      for (const neighbor of grid.topology.neighbors(current)) {
        if (!canStep(grid, current, neighbor, options)) continue;
        const step = options.tileCost?.(neighbor) ?? 1;
        if (step === null) continue;
        const nextCost = currentCost + step;
        if (nextCost > budget) continue;
        const key = coordKey(neighbor);
        const known = cost.get(key);
        if (known !== undefined && known <= nextCost) continue;
        cost.set(key, nextCost);
        parent.set(key, currentKey);
        next.push(neighbor);
      }
    }
    frontier = next;
  }

  if (!parent.has(goalKey)) return [];
  const path: Coord[] = [];
  let cursor = goalKey;
  while (cursor !== startKey) {
    path.push(coordFromKey(cursor));
    cursor = parent.get(cursor)!;
  }
  return path.reverse();
}
