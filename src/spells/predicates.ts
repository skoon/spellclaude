import type { EntityId } from '../core/ids';
import type { Coord } from '../grid/coords';
import type { Grid } from '../grid/grid';
import type { World } from '../entities/world';
import { healthFraction, heatFraction, isHostileTo } from '../entities/queries';
import type { StatusId } from '../status/ids';
import type { SurfaceKind } from '../surfaces/surface';

/**
 * Declarative predicate AST.
 *
 * Conditional spell logic is data, never a user-supplied closure. That is what
 * lets a crafted spell be serialized into a save file, diffed in the Workshop
 * UI, rendered as readable text, and — critically — *introspected by the enemy
 * AI*, which has to estimate what a spell will do before it is cast.
 */
export type Predicate =
  | { kind: 'always' }
  | { kind: 'target_exists' }
  | { kind: 'target_has_status'; status: StatusId }
  | { kind: 'target_on_surface'; surface: SurfaceKind }
  | { kind: 'target_health_below'; fraction: number }
  | { kind: 'target_is_hostile' }
  | { kind: 'caster_heat_above'; fraction: number }
  | { kind: 'tile_has_surface'; surface: SurfaceKind }
  | { kind: 'not'; of: Predicate }
  | { kind: 'all'; of: Predicate[] }
  | { kind: 'any'; of: Predicate[] };

export interface PredicateScope {
  readonly world: World;
  readonly grid: Grid;
  readonly caster: EntityId;
  readonly target: EntityId | null;
  readonly at: Coord;
}

export function evaluatePredicate(predicate: Predicate, scope: PredicateScope): boolean {
  const { world, grid, caster, target, at } = scope;
  switch (predicate.kind) {
    case 'always':
      return true;
    case 'target_exists':
      return target !== null && world.isAlive(target);
    case 'target_has_status':
      return target !== null && world.hasStatus(target, predicate.status);
    case 'target_on_surface': {
      if (target === null) return false;
      const position = world.positionOf(target);
      return position !== null && grid.surfaceAt(position)?.kind === predicate.surface;
    }
    case 'target_health_below':
      return target !== null && healthFraction(world, target) < predicate.fraction;
    case 'target_is_hostile':
      return target !== null && isHostileTo(world, caster, target);
    case 'caster_heat_above':
      return heatFraction(world, caster) > predicate.fraction;
    case 'tile_has_surface':
      return grid.surfaceAt(at)?.kind === predicate.surface;
    case 'not':
      return !evaluatePredicate(predicate.of, scope);
    case 'all':
      return predicate.of.every((p) => evaluatePredicate(p, scope));
    case 'any':
      return predicate.of.some((p) => evaluatePredicate(p, scope));
  }
}

/** Human-readable form, used by the Workshop tooltip and the ASCII harness. */
export function describePredicate(predicate: Predicate): string {
  switch (predicate.kind) {
    case 'always':
      return 'always';
    case 'target_exists':
      return 'target exists';
    case 'target_has_status':
      return `target is ${predicate.status}`;
    case 'target_on_surface':
      return `target stands in ${predicate.surface}`;
    case 'target_health_below':
      return `target below ${Math.round(predicate.fraction * 100)}% health`;
    case 'target_is_hostile':
      return 'target is hostile';
    case 'caster_heat_above':
      return `caster heat above ${Math.round(predicate.fraction * 100)}%`;
    case 'tile_has_surface':
      return `tile has ${predicate.surface}`;
    case 'not':
      return `not (${describePredicate(predicate.of)})`;
    case 'all':
      return predicate.of.map(describePredicate).join(' and ');
    case 'any':
      return predicate.of.map(describePredicate).join(' or ');
  }
}
