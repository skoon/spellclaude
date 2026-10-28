import { chebyshev, DIRECTIONS_8 } from '../grid/coords';
import { Rng } from '../core/rng';
import { canStepOnto, reachable } from '../encounter/paths';
import type { EncounterState, Fixture } from '../encounter/types';
import { add, inBounds, key, tileAt } from '../tactics/board';
import type { Coord } from '../tactics/events';
import type { BattleState } from '../tactics/types';

/**
 * Chamber templates (GAME_DESIGN.md §4.4): hand-built rooms with sockets that
 * a seed fills from the Folio's palette. The bones are authored so every room
 * reads; the sockets make sure no two visits look the same.
 *
 * Template legend, on top of the board glyphs in `tactics/board.ts`:
 *   P  your spawn          e  a place an enemy may start      w  where a ward stands (Protect)
 *   c  cover socket        1–4  terrain patch sockets (each digit fills as one patch)
 *   f  fixture socket      L  the Warden's place
 */

export interface ChamberTemplate {
  readonly id: string;
  readonly name: string;
  readonly rows: readonly string[];
  readonly elevation?: readonly string[];
  /** Patches a template insists on, e.g. ink beside the Warden's brazier. */
  readonly fixedPatches?: Readonly<Record<string, PatchFill>>;
}

export type PatchFill = '~' | '&' | '%' | '.';
type CoverFill = '=' | 'x' | '.';

/** The Drowned Archive palette: mostly water and ink, a little oil, sometimes nothing. */
const PATCH_FILLS: readonly { item: PatchFill; weight: number }[] = [
  { item: '~', weight: 40 },
  { item: '&', weight: 35 },
  { item: '%', weight: 10 },
  { item: '.', weight: 15 },
];

const COVER_FILLS: readonly { item: CoverFill; weight: number }[] = [
  { item: '=', weight: 50 },
  { item: 'x', weight: 30 },
  { item: '.', weight: 20 },
];

export const CHAMBERS: readonly ChamberTemplate[] = [
  {
    id: 'flooded_reading_room',
    name: 'The Flooded Reading Room',
    rows: [
      '############',
      '#....f...ee#',
      '#w........e#',
      '#.c.c..~~.e#',
      '#.c.c..~~e.#',
      '#.P....~~.e#',
      '#.11f..~~e.#',
      '#.11...~~.e#',
      '#......~~ee#',
      '############',
    ],
    elevation: [
      '            ',
      ' 2222222    ',
      ' 2222221    ',
      '            ',
      '            ',
      '            ',
      '            ',
      '            ',
      '            ',
      '            ',
    ],
  },
  {
    id: 'metal_stacks',
    name: 'The Metal Stacks',
    rows: [
      '############',
      '#.c....e...#',
      '#.=.=.=.=.e#',
      '#.=.=.=.=..#',
      '#P...11...e#',
      '#....11....#',
      '#.=.=.=.=.e#',
      '#.=.=.=.=..#',
      '#.f22.e..ee#',
      '############',
    ],
  },
  {
    id: 'sluice_gallery',
    name: 'The Sluice Gallery',
    rows: [
      '############',
      '#....~~....#',
      '#.c..~~..e.#',
      '#....~~..ee#',
      '#P...~~....#',
      '#..f....c.e#',
      '#w11.~~...e#',
      '#.11.~~.e..#',
      '#....~~...e#',
      '############',
    ],
  },
  {
    id: 'collapsed_carrels',
    name: 'The Collapsed Carrels',
    rows: [
      '############',
      '#..x...c..e#',
      '#.c..,,...e#',
      '#P..x..11..#',
      '#...c..11.e#',
      '#.........e#',
      '#.xf..c...e#',
      '#...22...x.#',
      '#...22..e.e#',
      '############',
    ],
  },
  {
    id: 'lectern_mezzanine',
    name: 'The Lectern Mezzanine',
    rows: [
      '############',
      '#......eeee#',
      '#..c...e..e#',
      '#P..11.....#',
      '#...11..c..#',
      '#..f.......#',
      '#......c..e#',
      '#..c...22.e#',
      '#......22ee#',
      '############',
    ],
    elevation: [
      '            ',
      '       1111 ',
      '       1111 ',
      '            ',
      '            ',
      '            ',
      '            ',
      '            ',
      '            ',
      '            ',
    ],
  },
  {
    id: 'reliquary_hall',
    name: 'The Reliquary Hall',
    rows: [
      '############',
      '#....=....e#',
      '#.c..=..c.e#',
      '#..w......e#',
      '#P...11...e#',
      '#....11..e.#',
      '#.c.f....c.#',
      '#....=....e#',
      '#....=..e.e#',
      '############',
    ],
  },
];

/** The Warden's room. The dais in the corner is the only ground the tide never reaches. */
export const DROWNED_NAVE: ChamberTemplate = {
  id: 'drowned_nave',
  name: 'The Drowned Nave',
  rows: [
    '############',
    '#f..=.....e#',
    '#...=...e..#',
    '#.P.....L..#',
    '#...11.....#',
    '#...11..e..#',
    '#.c.....c..#',
    '#......e...#',
    '#..f22...e.#',
    '############',
  ],
  elevation: [
    '            ',
    ' 111        ',
    ' 111        ',
    ' 111        ',
    '            ',
    '            ',
    '            ',
    '            ',
    '            ',
    '            ',
  ],
  fixedPatches: { '2': '&' },
};

/** A template with its sockets filled: concrete board rows plus where everyone and everything stands. */
export interface Chamber {
  readonly template: ChamberTemplate;
  readonly rows: string[];
  readonly spawn: Coord;
  readonly enemySpawns: Coord[];
  readonly ward: Coord | null;
  readonly warden: Coord | null;
  readonly fixtures: Fixture[];
}

/**
 * Fill a template's sockets. `drains` overrides what a lever empties —
 * the Warden's lever drains the tide rows rather than a channel.
 */
export function fillChamber(template: ChamberTemplate, seed: string, drains?: readonly Coord[]): Chamber {
  const rng = new Rng(`${seed}::chamber:${template.id}`);
  const grid = template.rows.map((row) => row.split(''));
  const patchFill = new Map<string, PatchFill>();
  let spawn: Coord | null = null;
  let ward: Coord | null = null;
  let warden: Coord | null = null;
  const enemySpawns: Coord[] = [];
  const fixtureSockets: Coord[] = [];

  grid.forEach((row, y) =>
    row.forEach((glyph, x) => {
      const at = { x, y };
      if (/[1-4]/.test(glyph)) {
        if (!patchFill.has(glyph)) patchFill.set(glyph, template.fixedPatches?.[glyph] ?? rng.weighted(PATCH_FILLS));
        row[x] = patchFill.get(glyph)!;
        return;
      }
      switch (glyph) {
        case 'P':
          spawn = at;
          row[x] = '.';
          break;
        case 'e':
          enemySpawns.push(at);
          row[x] = '.';
          break;
        case 'w':
          ward = at;
          row[x] = '.';
          break;
        case 'L':
          warden = at;
          row[x] = '.';
          break;
        case 'c':
          row[x] = rng.weighted(COVER_FILLS);
          break;
        case 'f':
          fixtureSockets.push(at);
          row[x] = '.';
          break;
      }
    }),
  );
  if (!spawn) throw new Error(`Chamber '${template.id}' has no player spawn`);

  const water = grid.flatMap((row, y) => row.flatMap((g, x) => (g === '~' ? [{ x, y }] : [])));
  const fixtures: Fixture[] = [];
  for (const at of fixtureSockets) {
    const flammableBeside = DIRECTIONS_8.some((d) => {
      const n = add(at, d);
      const g = grid[n.y]?.[n.x];
      return g === '&' || g === '%';
    });
    const leverTiles = drains ?? water;
    if (flammableBeside) {
      fixtures.push({ id: `brazier-${fixtures.length}`, kind: 'brazier', label: 'Brazier', x: at.x, y: at.y, used: false, tiles: [] });
    } else if (leverTiles.length > 0 && !fixtures.some((f) => f.kind === 'lever')) {
      fixtures.push({ id: `lever-${fixtures.length}`, kind: 'lever', label: 'Sluice lever', x: at.x, y: at.y, used: false, tiles: [...leverTiles] });
    } else {
      continue;
    }
    grid[at.y]![at.x] = 'F';
  }

  return { template, rows: grid.map((row) => row.join('')), spawn, enemySpawns, ward, warden, fixtures };
}

// ------------------------------------------------------------- validation

const REACTIVE_GROUND = new Set(['puddle', 'ink', 'oil', 'ice', 'grate']);
export const MIN_ENEMY_DISTANCE = 5;

/** Tiles you could walk to from `from` given all the time in the world, ignoring who is standing where. */
export function walkable(state: BattleState, from: Coord): Set<string> {
  const seen = new Set([key(from)]);
  const queue = [from];
  const empty: BattleState = { ...state, units: [] };
  while (queue.length > 0) {
    const at = queue.shift()!;
    for (const d of DIRECTIONS_8) {
      const next = add(at, d);
      if (seen.has(key(next)) || !canStepOnto(empty, at, next)) continue;
      seen.add(key(next));
      queue.push(next);
    }
  }
  return seen;
}

/** Connected groups of reactive ground — each puddle, slick or grate is one thing the board can do. */
function reactivePatches(state: BattleState): number {
  const board = state.board;
  const seen = new Set<string>();
  let patches = 0;
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const kind = tileAt(board, { x, y })?.ground?.kind;
      if (!kind || !REACTIVE_GROUND.has(kind) || seen.has(key({ x, y }))) continue;
      patches += 1;
      const queue = [{ x, y }];
      seen.add(key({ x, y }));
      while (queue.length > 0) {
        const at = queue.shift()!;
        for (const d of DIRECTIONS_8) {
          const n = add(at, d);
          if (!inBounds(board, n) || seen.has(key(n)) || tileAt(board, n)?.ground?.kind !== kind) continue;
          seen.add(key(n));
          queue.push(n);
        }
      }
    }
  }
  return patches;
}

/**
 * The §4.4 checks every generated encounter must pass before it can appear:
 * everything you must reach is reachable; there is cover within one Stride of
 * where you start; no enemy starts within 4 tiles; and the board offers at
 * least two environmental features to use.
 */
export function validateEncounter(encounter: EncounterState): string[] {
  const problems: string[] = [];
  const state = encounter.battle;
  const player = state.units.find((u) => u.id === encounter.player)!;

  const within = walkable(state, player);
  for (const unit of state.units) {
    if (unit.id === player.id) continue;
    if (!within.has(key(unit))) problems.push(`${unit.name} at ${key(unit)} cannot be reached`);
    if (unit.team === 'hostile' && chebyshev(unit, player) < MIN_ENEMY_DISTANCE) problems.push(`${unit.name} starts within ${MIN_ENEMY_DISTANCE - 1} tiles`);
  }

  const stride = [player as Coord, ...[...reachable(state, player).values()].map((path) => path[path.length - 1]!)];
  const covered = stride.some((at) =>
    DIRECTIONS_8.some((d) => {
      const kind = tileAt(state.board, add(at, d))?.kind;
      return kind === 'crate' || kind === 'shelf';
    }),
  );
  if (!covered) problems.push('no cover within one Stride of the spawn');

  const features = encounter.fixtures.length + reactivePatches(state);
  if (features < 2) problems.push(`only ${features} environmental feature${features === 1 ? '' : 's'}`);
  return problems;
}
