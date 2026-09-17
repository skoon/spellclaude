import { EventBus } from '../core/eventBus';
import { IdSource, vectorId, type EntityId, type SpellId, type VectorId } from '../core/ids';
import { Rng } from '../core/rng';
import type { Coord } from '../grid/coords';
import type { Grid } from '../grid/grid';
import type { World } from '../entities/world';
import type { EffectSpec } from '../spells/effects';
import type { CompiledSpell } from '../spells/compiler';
import type { SpellRegistries } from '../spells/registries';
import type { StatusRegistry } from '../status/registry';
import { SimulationBudget } from './budget';
import type { GameEvent } from './events';

export type PendingKind = 'mine' | 'delayed' | 'zone';

/**
 * An effect that outlives the cast that created it: an armed mine, a delayed
 * payload, a lingering zone. Drained by the turn scheduler at round start,
 * which is what makes cross-turn spell logic work at all.
 */
export interface PendingEffect {
  readonly id: number;
  readonly kind: PendingKind;
  readonly at: Coord;
  /** Round on which this fires (mine/delayed) or next ticks (zone). */
  fireOnRound: number;
  /** Rounds of life left. Zones tick each round; mines use 1. */
  remaining: number;
  readonly triggerRadius: number;
  readonly effect: EffectSpec;
  readonly source: EntityId;
  readonly spell: SpellId;
  readonly label: string;
}

export type SpellBook = ReadonlyMap<SpellId, CompiledSpell>;

/**
 * Everything a system needs to mutate the simulation, passed explicitly.
 *
 * No ambient singletons and no service locator: a test constructs a context,
 * runs one system against it, and reads the event log. That is the entire
 * testing strategy for the combat layer.
 */
export interface SimContext {
  readonly world: World;
  readonly grid: Grid;
  readonly rng: Rng;
  readonly bus: EventBus<GameEvent>;
  readonly statusRegistry: StatusRegistry;
  readonly spellRegistries: SpellRegistries;
  readonly spellBook: SpellBook;
  readonly budget: SimulationBudget;
  /** Current round number; mutated by the turn scheduler. */
  round: number;
  readonly pending: PendingEffect[];
  nextVectorId(): VectorId;
  nextEffectId(): number;
  spell(id: SpellId): CompiledSpell | undefined;
  emit(event: GameEvent): void;
}

export interface SimContextInit {
  readonly world: World;
  readonly grid: Grid;
  readonly seed: number | string;
  readonly statusRegistry: StatusRegistry;
  readonly spellRegistries: SpellRegistries;
  readonly spellBook: SpellBook;
  readonly bus?: EventBus<GameEvent>;
  readonly budget?: SimulationBudget;
  readonly round?: number;
}

export function createSimContext(init: SimContextInit): SimContext {
  const vectorIds = new IdSource();
  const effectIds = new IdSource();
  const bus = init.bus ?? new EventBus<GameEvent>();

  const context: SimContext = {
    world: init.world,
    grid: init.grid,
    rng: new Rng(init.seed),
    bus,
    statusRegistry: init.statusRegistry,
    spellRegistries: init.spellRegistries,
    spellBook: init.spellBook,
    budget: init.budget ?? new SimulationBudget(),
    round: init.round ?? 1,
    pending: [],
    nextVectorId: () => vectorId(vectorIds.take()),
    nextEffectId: () => effectIds.take(),
    spell: (id) => init.spellBook.get(id),
    emit: (event) => {
      bus.emit(event);
    },
  };
  return context;
}
