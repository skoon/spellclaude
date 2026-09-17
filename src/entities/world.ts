import { IdSource, entityId, type EntityId, type SpellId } from '../core/ids';
import { coordKey, type Coord } from '../grid/coords';
import {
  makeHealth,
  makePhysique,
  makeResources,
  type ActiveStatus,
  type Brain,
  type Caster,
  type Faction,
  type Health,
  type Intent,
  type Name,
  type Physique,
  type Position,
  type Resources,
  type Statuses,
  type Team,
} from './components';

export interface SpawnSpec {
  readonly label: string;
  readonly glyph: string;
  readonly team: Team;
  readonly coord: Coord;
  readonly health?: Partial<Health> & { max: number };
  readonly resources?: Partial<Resources>;
  readonly physique?: Physique;
  readonly spells?: readonly SpellId[];
  readonly brain?: Brain;
}

/**
 * ECS-lite entity store: an integer id plus one map per component.
 *
 * A full archetype ECS buys cache locality that a 24-unit tactical board never
 * needs, at the cost of a lot of machinery. Component maps give the same
 * decoupling — systems are free functions over the maps they care about — with
 * none of the indirection.
 */
export class World {
  private readonly ids = new IdSource();

  readonly positions = new Map<EntityId, Position>();
  readonly factions = new Map<EntityId, Faction>();
  readonly names = new Map<EntityId, Name>();
  readonly healths = new Map<EntityId, Health>();
  readonly resources = new Map<EntityId, Resources>();
  readonly statuses = new Map<EntityId, Statuses>();
  readonly casters = new Map<EntityId, Caster>();
  readonly physiques = new Map<EntityId, Physique>();
  readonly brains = new Map<EntityId, Brain>();
  readonly intents = new Map<EntityId, Intent>();

  private readonly occupancy = new Map<string, EntityId>();
  private readonly alive = new Set<EntityId>();

  spawn(spec: SpawnSpec): EntityId {
    const id = entityId(this.ids.take());
    this.alive.add(id);
    this.positions.set(id, { coord: spec.coord });
    this.occupancy.set(coordKey(spec.coord), id);
    this.factions.set(id, { team: spec.team });
    this.names.set(id, { label: spec.label, glyph: spec.glyph });

    const health = makeHealth(spec.health?.max ?? 20, spec.health?.armor ?? 0, spec.health?.resistances ?? {});
    if (spec.health?.current !== undefined) health.current = spec.health.current;
    this.healths.set(id, health);

    this.resources.set(id, makeResources(spec.resources));
    this.statuses.set(id, { active: [] });
    this.physiques.set(id, spec.physique ?? makePhysique());
    this.casters.set(id, { knownSpells: [...(spec.spells ?? [])], cooldowns: new Map() });
    this.intents.set(id, { telegraph: null });
    if (spec.brain) this.brains.set(id, spec.brain);
    return id;
  }

  despawn(id: EntityId): void {
    const position = this.positions.get(id);
    if (position && this.occupancy.get(coordKey(position.coord)) === id) {
      this.occupancy.delete(coordKey(position.coord));
    }
    this.alive.delete(id);
    this.positions.delete(id);
    this.factions.delete(id);
    // `names` is deliberately kept: the event log is narrated after the fact,
    // and a corpse still needs a name in the line that describes its death.
    this.healths.delete(id);
    this.resources.delete(id);
    this.statuses.delete(id);
    this.casters.delete(id);
    this.physiques.delete(id);
    this.brains.delete(id);
    this.intents.delete(id);
  }

  isAlive(id: EntityId): boolean {
    if (!this.alive.has(id)) return false;
    const health = this.healths.get(id);
    return health === undefined || health.current > 0;
  }

  entities(): EntityId[] {
    return [...this.alive];
  }

  livingEntities(): EntityId[] {
    return this.entities().filter((id) => this.isAlive(id));
  }

  positionOf(id: EntityId): Coord | null {
    return this.positions.get(id)?.coord ?? null;
  }

  entityAt(c: Coord): EntityId | null {
    const id = this.occupancy.get(coordKey(c));
    return id !== undefined && this.isAlive(id) ? id : null;
  }

  isOccupied(c: Coord): boolean {
    return this.entityAt(c) !== null;
  }

  /** Teleport/step an entity, keeping the occupancy index consistent. */
  placeAt(id: EntityId, to: Coord): void {
    const position = this.positions.get(id);
    if (!position) return;
    if (this.occupancy.get(coordKey(position.coord)) === id) {
      this.occupancy.delete(coordKey(position.coord));
    }
    position.coord = to;
    this.occupancy.set(coordKey(to), id);
  }

  teamOf(id: EntityId): Team {
    return this.factions.get(id)?.team ?? 'neutral';
  }

  labelOf(id: EntityId): string {
    return this.names.get(id)?.label ?? `entity#${id}`;
  }

  statusList(id: EntityId): ActiveStatus[] {
    return this.statuses.get(id)?.active ?? [];
  }

  hasStatus(id: EntityId, status: ActiveStatus['id']): boolean {
    return this.statusList(id).some((s) => s.id === status);
  }
}
