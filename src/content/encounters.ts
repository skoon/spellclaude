import type { EntityId } from '../core/ids';
import { Grid } from '../grid/grid';
import { makePhysique } from '../entities/components';
import { World } from '../entities/world';
import { createSimContext, type SimContext } from '../sim/context';
import { makeSurface } from '../surfaces/surface';
import { createStatusRegistry } from './statuses';
import { spellRegistries } from './registries';
import { demoSpellBook } from './spellbook';
import {
  COLLAPSING_VOID_MINE,
  GLACIAL_RICOCHET,
  IGNITING_CHAIN_LIGHTNING,
  KINETIC_SLUG,
  TIDAL_BURST,
} from './spells.demo';
import { CINDER_CULTIST, IRON_ADEPT, SLAG_HOUND, spawnEnemy } from './enemies';

export interface Scenario {
  readonly ctx: SimContext;
  readonly player: EntityId;
  readonly enemies: readonly EntityId[];
}

/**
 * The demo board.
 *
 * Laid out to make every system reachable inside a short game: a water channel
 * for conduction and flash-freezing, an oil slick beside flammable foliage, a
 * raised platform for elevation and line of sight, and destructible crates for
 * cover that does not last.
 */
const MAP = [
  '############',
  '#..."".....#',
  '#....."...,#',
  '#.x........#',
  '#..........#',
  '#.......x..#',
  '#,.........#',
  '#...."".x..#',
  '#..........#',
  '############',
];

const ELEVATION = [
  '000000000000',
  '000000011100',
  '000000011100',
  '000000011100',
  '000000000000',
  '000000000000',
  '000000000000',
  '000000000000',
  '000000000000',
  '000000000000',
];

export function buildDemoScenario(seed: number | string = 'spellcraft-demo'): Scenario {
  const grid = Grid.fromAscii(MAP, ELEVATION);
  const world = new World();

  // A shallow channel down the middle: the conduction and flash-freeze playground.
  for (let y = 3; y <= 6; y++) grid.setSurface({ x: 5, y }, makeSurface('water', 6, Number.POSITIVE_INFINITY));
  grid.setSurface({ x: 6, y: 5 }, makeSurface('water', 6, Number.POSITIVE_INFINITY));

  // An oil slick under the foliage on the south side.
  for (const at of [
    { x: 4, y: 7 },
    { x: 5, y: 7 },
    { x: 4, y: 8 },
  ]) {
    grid.setSurface(at, makeSurface('oil', 5, Number.POSITIVE_INFINITY));
  }

  const player = world.spawn({
    label: 'Adept',
    glyph: '@',
    team: 'player',
    coord: { x: 2, y: 4 },
    health: { max: 46, armor: 1 },
    resources: { apMax: 5, manaMax: 60, mana: 60, heatCapacity: 28, heatDecay: 7 },
    physique: makePhysique(10, ['grounded']),
    spells: [
      GLACIAL_RICOCHET.id,
      IGNITING_CHAIN_LIGHTNING.id,
      COLLAPSING_VOID_MINE.id,
      KINETIC_SLUG.id,
      TIDAL_BURST.id,
    ],
  });

  const enemies = [
    spawnEnemy(world, CINDER_CULTIST, { x: 9, y: 2 }),
    spawnEnemy(world, SLAG_HOUND, { x: 8, y: 5 }),
    spawnEnemy(world, IRON_ADEPT, { x: 9, y: 7 }),
  ];

  const ctx = createSimContext({
    world,
    grid,
    seed,
    statusRegistry: createStatusRegistry(),
    spellRegistries,
    spellBook: demoSpellBook(),
  });

  return { ctx, player, enemies };
}
