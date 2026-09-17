import type { EntityId } from '../core/ids';
import { chebyshev, type Coord } from '../grid/coords';
import type { Team } from './components';
import type { World } from './world';

export const isHostileTo = (world: World, a: EntityId, b: EntityId): boolean => {
  const teamA = world.teamOf(a);
  const teamB = world.teamOf(b);
  if (teamA === 'neutral' || teamB === 'neutral') return false;
  return teamA !== teamB;
};

export const isAlliedWith = (world: World, a: EntityId, b: EntityId): boolean =>
  a !== b && world.teamOf(a) === world.teamOf(b);

export function entitiesOnTeam(world: World, team: Team): EntityId[] {
  return world.livingEntities().filter((id) => world.teamOf(id) === team);
}

export function enemiesOf(world: World, id: EntityId): EntityId[] {
  return world.livingEntities().filter((other) => isHostileTo(world, id, other));
}

export function alliesOf(world: World, id: EntityId): EntityId[] {
  return world.livingEntities().filter((other) => isAlliedWith(world, id, other));
}

export function entitiesWithin(world: World, center: Coord, radius: number): EntityId[] {
  return world.livingEntities().filter((id) => {
    const position = world.positionOf(id);
    return position !== null && chebyshev(position, center) <= radius;
  });
}

/** Nearest matching entity, with a deterministic tiebreak on id. */
export function nearestEntity(
  world: World,
  from: Coord,
  candidates: readonly EntityId[],
): EntityId | null {
  let best: EntityId | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const id of candidates) {
    const position = world.positionOf(id);
    if (!position) continue;
    const distance = chebyshev(from, position);
    if (distance < bestDistance || (distance === bestDistance && best !== null && id < best)) {
      best = id;
      bestDistance = distance;
    }
  }
  return best;
}

export function healthFraction(world: World, id: EntityId): number {
  const health = world.healths.get(id);
  if (!health || health.max <= 0) return 0;
  return health.current / health.max;
}

export function heatFraction(world: World, id: EntityId): number {
  const resources = world.resources.get(id);
  if (!resources || resources.heatCapacity <= 0) return 0;
  return resources.heat / resources.heatCapacity;
}
