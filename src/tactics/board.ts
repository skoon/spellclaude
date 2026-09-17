import { chebyshev, directionTowards, lineTiles, type Direction } from '../grid/coords';
import type { GroundKind } from '../grammar/types';
import type { Coord } from './events';
import type { BattleState, Board, Tile, TileKind, Unit } from './types';

/**
 * Board queries for the v2 rules.
 *
 * ASCII legend (maps in tests and chamber templates are written this way):
 *   .  floor    #  wall      x  crate (destructible, full cover)
 *   =  metal shelf (destructible, full cover, conducts)   O  chasm   F  fixture (lever, brazier)
 *   ,  rubble   ~  puddle    %  oil     &  ink     -  ice    +  metal grate
 */

const TILE_GLYPHS: Readonly<Record<string, { kind: TileKind; ground?: GroundKind; integrity?: number }>> = {
  '.': { kind: 'floor' },
  '#': { kind: 'wall' },
  x: { kind: 'crate', integrity: 12 },
  '=': { kind: 'shelf', integrity: 10 },
  O: { kind: 'chasm' },
  F: { kind: 'fixture' },
  ',': { kind: 'floor', ground: 'rubble' },
  '~': { kind: 'floor', ground: 'puddle' },
  '%': { kind: 'floor', ground: 'oil' },
  '&': { kind: 'floor', ground: 'ink' },
  '-': { kind: 'floor', ground: 'ice' },
  '+': { kind: 'floor', ground: 'grate' },
};

export function boardFromAscii(rows: readonly string[], elevation?: readonly string[]): Board {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const tiles: Tile[] = [];
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error(`Ragged map row ${y}: expected ${width}, got ${row.length}`);
    for (let x = 0; x < width; x++) {
      const glyph = row[x]!;
      const spec = TILE_GLYPHS[glyph];
      if (!spec) throw new Error(`Unknown map glyph '${glyph}' at (${x},${y})`);
      const level = elevation?.[y]?.[x];
      tiles.push({
        kind: spec.kind,
        elevation: level === undefined || level === ' ' ? 0 : Number(level),
        integrity: spec.integrity ?? null,
        ground: spec.ground ? { kind: spec.ground, remaining: null, source: null, potency: 0, restores: null } : null,
        air: null,
        structure: null,
      });
    }
  });
  return { width, height, tiles };
}

export const inBounds = (board: Board, c: Coord): boolean => c.x >= 0 && c.y >= 0 && c.x < board.width && c.y < board.height;

export function tileAt(board: Board, c: Coord): Tile | null {
  return inBounds(board, c) ? board.tiles[c.y * board.width + c.x]! : null;
}

export const key = (c: Coord): string => `${c.x},${c.y}`;

export const add = (c: Coord, d: Direction, n = 1): Coord => ({ x: c.x + d.dx * n, y: c.y + d.dy * n });

/** Walls, standing objects and spell structures stop movement. Chasms are enterable — you fall. */
export function blocksMovement(board: Board, c: Coord): boolean {
  const tile = tileAt(board, c);
  if (!tile) return true;
  return tile.kind === 'wall' || tile.kind === 'crate' || tile.kind === 'shelf' || tile.kind === 'fixture' || tile.structure !== null;
}

/** What stops a projectile or beam. Frost walls stop projectiles but can be seen through. */
export function blocksProjectiles(board: Board, c: Coord): boolean {
  return blocksMovement(board, c);
}

export function blocksSight(board: Board, c: Coord): boolean {
  const tile = tileAt(board, c);
  if (!tile) return true;
  if (tile.kind === 'wall' || tile.kind === 'crate' || tile.kind === 'shelf') return true;
  if (tile.structure && tile.structure.source !== 'frost') return true;
  return tile.air?.kind === 'smoke' || tile.air?.kind === 'steam' || tile.air?.kind === 'darkness';
}

/** Metal shelves, grates, puddles and steam carry current (GAME_DESIGN.md §3.2). */
export function conducts(board: Board, c: Coord): boolean {
  const tile = tileAt(board, c);
  if (!tile) return false;
  return tile.kind === 'shelf' || tile.ground?.kind === 'puddle' || tile.ground?.kind === 'grate' || tile.air?.kind === 'steam';
}

export function isFlammable(board: Board, c: Coord): boolean {
  const g = tileAt(board, c)?.ground?.kind;
  return g === 'oil' || g === 'ink' || g === 'overgrowth';
}

export const elevationAt = (board: Board, c: Coord): number => tileAt(board, c)?.elevation ?? 0;

export function unitAt(state: BattleState, c: Coord): Unit | null {
  return state.units.find((u) => u.alive && u.x === c.x && u.y === c.y) ?? null;
}

export function unitById(state: BattleState, id: number): Unit | null {
  return state.units.find((u) => u.id === id) ?? null;
}

export const livingUnits = (state: BattleState): Unit[] => state.units.filter((u) => u.alive);

export const areAllies = (a: Unit, b: Unit): boolean => a.team === b.team && a.team !== 'neutral';

export const areEnemies = (a: Unit, b: Unit): boolean => a.team !== b.team && a.team !== 'neutral' && b.team !== 'neutral';

/**
 * Line of sight over the supercover line. A tile occludes if it blocks sight
 * or stands higher than both endpoints. Endpoints never occlude themselves.
 */
export function hasSight(board: Board, from: Coord, to: Coord): boolean {
  const ceiling = Math.max(elevationAt(board, from), elevationAt(board, to));
  for (const tile of lineTiles(from, to)) {
    if ((tile.x === from.x && tile.y === from.y) || (tile.x === to.x && tile.y === to.y)) continue;
    if (blocksSight(board, tile)) return false;
    if (elevationAt(board, tile) > ceiling) return false;
  }
  return true;
}

/**
 * Directional half cover (GAME_DESIGN.md §3.1): rubble on the tile the shot
 * passes through on its way in reduces damage by 2, unless the attacker has
 * the high ground. Full cover never reaches this function — it blocks the shot.
 */
export function halfCoverBetween(board: Board, attacker: Coord, defender: Coord): boolean {
  if (chebyshev(attacker, defender) <= 1) return false;
  if (elevationAt(board, attacker) > elevationAt(board, defender)) return false;
  const incoming = directionTowards(defender, attacker);
  const shield = add(defender, incoming);
  return tileAt(board, shield)?.ground?.kind === 'rubble';
}
