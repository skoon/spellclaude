import type { EntityId, SpellId } from '../src/core/ids';
import type { Coord } from '../src/grid/coords';
import { Grid } from '../src/grid/grid';
import { makePhysique, type PhysiqueFlag, type Team } from '../src/entities/components';
import { World } from '../src/entities/world';
import { createSimContext, type SimContext } from '../src/sim/context';
import { SimulationBudget, type BudgetLimits } from '../src/sim/budget';
import { eventsOfKind, type GameEvent, type GameEventKind } from '../src/sim/events';
import { compileSpell, type CompiledSpell } from '../src/spells/compiler';
import type { SpellDefinition } from '../src/spells/nodes';
import { createStatusRegistry } from '../src/content/statuses';
import { spellRegistries } from '../src/content/registries';
import { TUNING } from '../src/content/tuning';
import { makeSurface, type SurfaceKind } from '../src/surfaces/surface';

export interface TestContextOptions {
  readonly map?: readonly string[];
  readonly elevation?: readonly string[];
  readonly seed?: number | string;
  readonly spells?: readonly SpellDefinition[];
  /** Override simulation limits, to exercise the budget guards directly. */
  readonly budget?: Partial<BudgetLimits>;
}

/** A plain 10x10 room with a wall border. */
export const OPEN_ROOM: readonly string[] = [
  '##########',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '##########',
];

export function makeContext(options: TestContextOptions = {}): SimContext {
  const grid = Grid.fromAscii(options.map ?? OPEN_ROOM, options.elevation);
  const world = new World();

  const spellBook = new Map<SpellId, CompiledSpell>();
  for (const definition of options.spells ?? []) {
    const compiled = compileSpell(definition, spellRegistries);
    if (!compiled.ok) {
      throw new Error(`test fixture spell '${definition.name}' failed to compile: ${JSON.stringify(compiled.error)}`);
    }
    spellBook.set(definition.id, compiled.value);
  }

  return createSimContext({
    world,
    grid,
    seed: options.seed ?? 'test',
    statusRegistry: createStatusRegistry(),
    spellRegistries,
    spellBook,
    budget: options.budget
      ? new SimulationBudget({ ...TUNING.simulation, ...options.budget })
      : undefined,
  });
}

export interface SpawnOptions {
  readonly team?: Team;
  readonly hp?: number;
  readonly armor?: number;
  readonly mass?: number;
  readonly flags?: readonly PhysiqueFlag[];
  readonly spells?: readonly SpellId[];
  readonly ap?: number;
  readonly mana?: number;
  readonly heatCapacity?: number;
  readonly label?: string;
}

export function spawn(ctx: SimContext, coord: Coord, options: SpawnOptions = {}): EntityId {
  return ctx.world.spawn({
    label: options.label ?? (options.team === 'player' ? 'Player' : 'Dummy'),
    glyph: options.team === 'player' ? '@' : 'd',
    team: options.team ?? 'hostile',
    coord,
    health: { max: options.hp ?? 100, armor: options.armor ?? 0 },
    resources: {
      apMax: options.ap ?? 6,
      manaMax: options.mana ?? 500,
      mana: options.mana ?? 500,
      heatCapacity: options.heatCapacity ?? 1000,
      heatDecay: 0,
    },
    physique: makePhysique(options.mass ?? 10, options.flags ?? []),
    spells: options.spells ?? [],
  });
}

export function paint(ctx: SimContext, kind: SurfaceKind, tiles: readonly Coord[], amount = 5, duration = 10): void {
  for (const tile of tiles) ctx.grid.setSurface(tile, makeSurface(kind, amount, duration));
}

export function line(y: number, fromX: number, toX: number): Coord[] {
  const out: Coord[] = [];
  for (let x = fromX; x <= toX; x++) out.push({ x, y });
  return out;
}

/** Events of a kind emitted since a mark — the standard assertion surface. */
export function since<K extends GameEventKind>(
  ctx: SimContext,
  mark: number,
  kind: K,
): Extract<GameEvent, { kind: K }>[] {
  return eventsOfKind(ctx.bus.since(mark), kind);
}

export function healthOf(ctx: SimContext, entity: EntityId): number {
  return ctx.world.healths.get(entity)?.current ?? 0;
}

/** Total damage dealt to an entity since a mark. */
export function damageTaken(ctx: SimContext, mark: number, entity: EntityId): number {
  return since(ctx, mark, 'damage.dealt')
    .filter((event) => event.target === entity)
    .reduce((sum, event) => sum + event.amount, 0);
}
