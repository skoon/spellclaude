import type { EntityId, SpellId, VectorId } from '../core/ids';
import type { Coord, Direction } from '../grid/coords';
import type { TerrainKind } from '../grid/gridNode';
import type { Team, Telegraph } from '../entities/components';
import type { ElementKind } from '../spells/elements';
import type { StatusId } from '../status/ids';
import type { SurfaceKind } from '../surfaces/surface';

export type CastRejection =
  | 'unknown_spell'
  | 'on_cooldown'
  | 'not_enough_ap'
  | 'not_enough_mana'
  | 'out_of_range'
  | 'no_line_of_sight'
  | 'illegal_target'
  | 'friendly_fire_blocked'
  | 'caster_incapacitated'
  | 'target_out_of_bounds';

export type BacklashOutcome = 'none' | 'fizzle' | 'misfire' | 'surge' | 'wild_surge';

export type MoveCause = 'walk' | 'knockback' | 'pull' | 'slide' | 'teleport';

export type GameEvent =
  // --- casting ---
  | { kind: 'cast.rejected'; caster: EntityId; spell: SpellId; reason: CastRejection }
  | { kind: 'cast.begun'; caster: EntityId; spell: SpellId; target: Coord }
  | { kind: 'cast.completed'; caster: EntityId; spell: SpellId }
  | { kind: 'resource.spent'; entity: EntityId; ap: number; mana: number }
  | { kind: 'cooldown.set'; entity: EntityId; spell: SpellId; rounds: number }

  // --- entropy / backlash ---
  | { kind: 'entropy.gained'; entity: EntityId; amount: number; heat: number; capacity: number }
  | { kind: 'entropy.vented'; entity: EntityId; amount: number; heat: number }
  | { kind: 'entropy.backlash'; entity: EntityId; outcome: BacklashOutcome; severity: number; detail: string }

  // --- trajectory simulation ---
  | { kind: 'vector.spawned'; vector: VectorId; parent: VectorId | null; origin: Coord; direction: Direction; element: ElementKind; power: number; depth: number }
  | { kind: 'vector.moved'; vector: VectorId; from: Coord; to: Coord }
  | { kind: 'vector.bounced'; vector: VectorId; at: Coord; direction: Direction; remaining: number }
  | { kind: 'vector.forked'; vector: VectorId; into: VectorId[]; at: Coord }
  | { kind: 'vector.blocked'; vector: VectorId; at: Coord; by: 'wall' | 'bounds' | 'terrain' }
  | { kind: 'vector.expired'; vector: VectorId; at: Coord }
  | { kind: 'impact'; vector: VectorId | null; at: Coord; target: EntityId | null }
  | { kind: 'chain.jumped'; from: Coord; to: Coord; index: number; target: EntityId }

  // --- damage and death ---
  | { kind: 'damage.dealt'; source: EntityId | null; target: EntityId; amount: number; raw: number; element: ElementKind; tags: readonly string[] }
  | { kind: 'damage.negated'; target: EntityId; amount: number; reason: string }
  | { kind: 'entity.healed'; target: EntityId; amount: number }
  | { kind: 'entity.died'; entity: EntityId; killer: EntityId | null }

  // --- statuses ---
  | { kind: 'status.applied'; entity: EntityId; status: StatusId; stacks: number; duration: number }
  | { kind: 'status.refreshed'; entity: EntityId; status: StatusId; duration: number }
  | { kind: 'status.stacked'; entity: EntityId; status: StatusId; stacks: number }
  | { kind: 'status.expired'; entity: EntityId; status: StatusId }
  | { kind: 'status.consumed'; entity: EntityId; status: StatusId; by: string }
  | { kind: 'status.tick'; entity: EntityId; status: StatusId; damage: number }
  | { kind: 'combo.triggered'; name: string; entity: EntityId; element: ElementKind }

  // --- surfaces ---
  | { kind: 'surface.created'; at: Coord; surface: SurfaceKind; amount: number }
  | { kind: 'surface.reacted'; at: Coord; from: SurfaceKind; to: SurfaceKind | null; element: ElementKind }
  | { kind: 'surface.removed'; at: Coord; surface: SurfaceKind }
  | { kind: 'surface.spread'; from: Coord; to: Coord; surface: SurfaceKind }
  | { kind: 'surface.tick'; at: Coord; surface: SurfaceKind; entity: EntityId; damage: number }
  | { kind: 'conduction'; origin: Coord; tiles: Coord[]; affected: EntityId[] }

  // --- movement ---
  | { kind: 'entity.moved'; entity: EntityId; from: Coord; to: Coord; cause: MoveCause }
  | { kind: 'entity.knockback'; entity: EntityId; from: Coord; to: Coord; distance: number }
  | { kind: 'entity.collided'; entity: EntityId; into: EntityId | 'terrain'; impactDamage: number }

  // --- terrain ---
  | { kind: 'terrain.damaged'; at: Coord; amount: number }
  | { kind: 'terrain.destroyed'; at: Coord; into: TerrainKind }

  // --- deferred effects and triggers ---
  | { kind: 'effect.scheduled'; id: number; at: Coord; round: number; label: string }
  | { kind: 'effect.triggered'; id: number; at: Coord; label: string }
  | { kind: 'trigger.fired'; trigger: string; source: SpellId; at: Coord; depth: number }
  | { kind: 'condition.evaluated'; predicate: string; at: Coord; result: boolean }
  | { kind: 'budget.exceeded'; what: 'vectors' | 'trigger_depth' | 'chain_links'; limit: number }

  // --- turn structure ---
  | { kind: 'round.start'; round: number }
  | { kind: 'round.end'; round: number }
  | { kind: 'turn.start'; entity: EntityId; round: number }
  | { kind: 'turn.end'; entity: EntityId; round: number }
  | { kind: 'telegraph.published'; entity: EntityId; telegraph: Telegraph }
  | { kind: 'telegraph.executed'; entity: EntityId; telegraph: Telegraph }
  | { kind: 'battle.ended'; victor: Team | 'draw'; round: number }

  // --- narration ---
  | { kind: 'log'; text: string };

export type GameEventKind = GameEvent['kind'];

export function eventsOfKind<K extends GameEventKind>(
  events: readonly GameEvent[],
  kind: K,
): Extract<GameEvent, { kind: K }>[] {
  return events.filter((e): e is Extract<GameEvent, { kind: K }> => e.kind === kind);
}

export function totalDamageTo(events: readonly GameEvent[], target: EntityId): number {
  return eventsOfKind(events, 'damage.dealt')
    .filter((e) => e.target === target)
    .reduce((sum, e) => sum + e.amount, 0);
}
