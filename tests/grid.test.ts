import { describe, expect, it } from 'vitest';
import { chebyshev, directionTowards, lineTiles } from '../src/grid/coords';
import { Grid } from '../src/grid/grid';
import { hasLineOfSight } from '../src/grid/los';
import { coverBetween } from '../src/grid/cover';
import { canStep, findPath, reachableTiles } from '../src/grid/path';
import { makeSurface } from '../src/surfaces/surface';
import { OPEN_ROOM } from './helpers';

describe('coords', () => {
  it('walks a straight horizontal line tile by tile', () => {
    expect(lineTiles({ x: 0, y: 0 }, { x: 3, y: 0 })).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ]);
  });

  it('includes both orthogonal neighbours at a diagonal crossing', () => {
    // Supercover, not plain Bresenham: a projectile must not slip between two
    // diagonally-touching walls.
    const tiles = lineTiles({ x: 0, y: 0 }, { x: 2, y: 2 });
    expect(tiles).toContainEqual({ x: 1, y: 0 });
    expect(tiles).toContainEqual({ x: 0, y: 1 });
    expect(tiles.at(-1)).toEqual({ x: 2, y: 2 });
  });

  it('snaps directions onto the eight grid headings', () => {
    expect(directionTowards({ x: 0, y: 0 }, { x: 5, y: 0 })).toEqual({ dx: 1, dy: 0 });
    expect(directionTowards({ x: 0, y: 0 }, { x: 0, y: -5 })).toEqual({ dx: 0, dy: -1 });
    expect(directionTowards({ x: 0, y: 0 }, { x: 4, y: 4 })).toEqual({ dx: 1, dy: 1 });
    expect(directionTowards({ x: 5, y: 5 }, { x: 0, y: 5 })).toEqual({ dx: -1, dy: 0 });
  });
});

describe('line of sight', () => {
  const walled = Grid.fromAscii([
    '#######',
    '#.....#',
    '#.###.#',
    '#.....#',
    '#######',
  ]);

  it('sees down an open corridor', () => {
    expect(hasLineOfSight(walled, { x: 1, y: 1 }, { x: 5, y: 1 }).visible).toBe(true);
  });

  it('is blocked by a wall and reports where', () => {
    const result = hasLineOfSight(walled, { x: 2, y: 1 }, { x: 2, y: 3 });
    expect(result.visible).toBe(false);
    expect(result.blockedAt).toEqual({ x: 2, y: 2 });
  });

  it('is symmetric', () => {
    const a = { x: 1, y: 1 };
    const b = { x: 4, y: 3 };
    expect(hasLineOfSight(walled, a, b).visible).toBe(hasLineOfSight(walled, b, a).visible);
  });

  it('never blocks on the endpoints themselves', () => {
    const grid = Grid.fromAscii(['###', '#.#', '###']);
    expect(hasLineOfSight(grid, { x: 1, y: 1 }, { x: 1, y: 1 }).visible).toBe(true);
  });

  it('is blocked by terrain higher than both endpoints', () => {
    const grid = Grid.fromAscii(['.....'], ['00300']);
    expect(hasLineOfSight(grid, { x: 0, y: 0 }, { x: 4, y: 0 }).visible).toBe(false);
  });

  it('shoots over cover from equal high ground', () => {
    const grid = Grid.fromAscii(['.....'], ['30003']);
    expect(hasLineOfSight(grid, { x: 0, y: 0 }, { x: 4, y: 0 }).visible).toBe(true);
  });

  it('is blocked by smoke', () => {
    const grid = Grid.fromAscii(['.....']);
    expect(hasLineOfSight(grid, { x: 0, y: 0 }, { x: 4, y: 0 }).visible).toBe(true);
    grid.setSurface({ x: 2, y: 0 }, makeSurface('smoke', 3, 3));
    expect(hasLineOfSight(grid, { x: 0, y: 0 }, { x: 4, y: 0 }).visible).toBe(false);
  });
});

describe('cover', () => {
  it('grants half cover from rubble on the incoming side', () => {
    const grid = Grid.fromAscii(['.,...']);
    const cover = coverBetween(grid, { x: 0, y: 0 }, { x: 2, y: 0 });
    expect(cover.kind).toBe('half');
    expect(cover.damageMultiplier).toBe(0.75);
    expect(cover.source).toEqual({ x: 1, y: 0 });
  });

  it('gives nothing when the shot comes from the unprotected side', () => {
    const grid = Grid.fromAscii(['.,...']);
    expect(coverBetween(grid, { x: 4, y: 0 }, { x: 2, y: 0 }).kind).toBe('none');
  });

  it('is degraded one step by elevation advantage', () => {
    const grid = Grid.fromAscii(['.,...'], ['20000']);
    // Attacker on high ground shooting past rubble: half cover becomes none.
    expect(coverBetween(grid, { x: 0, y: 0 }, { x: 2, y: 0 }).kind).toBe('none');
  });

  it('downgrades full cover to half from high ground', () => {
    const grid = Grid.fromAscii(['.x...'], ['20000']);
    expect(coverBetween(grid, { x: 0, y: 0 }, { x: 2, y: 0 }).kind).toBe('half');
  });
});

describe('pathing', () => {
  const room = Grid.fromAscii(OPEN_ROOM);

  it('reaches exactly the tiles within budget', () => {
    const reachable = reachableTiles(room, { x: 5, y: 5 }, 2);
    for (const tile of reachable.values()) {
      expect(chebyshev(tile.coord, { x: 5, y: 5 })).toBeLessThanOrEqual(2);
    }
    expect(reachable.has('5,3')).toBe(true);
    expect(reachable.has('5,2')).toBe(false);
  });

  it('routes around walls', () => {
    const maze = Grid.fromAscii([
      '#####',
      '#...#',
      '#.#.#',
      '#...#',
      '#####',
    ]);
    const path = findPath(maze, { x: 1, y: 1 }, { x: 3, y: 3 }, 10);
    expect(path.length).toBeGreaterThan(0);
    expect(path.at(-1)).toEqual({ x: 3, y: 3 });
    expect(path).not.toContainEqual({ x: 2, y: 2 });
  });

  it('returns an empty path when the goal is unreachable within budget', () => {
    expect(findPath(room, { x: 1, y: 1 }, { x: 8, y: 8 }, 2)).toEqual([]);
  });

  it('refuses to step over an occupied tile', () => {
    const occupied = new Set(['2,1']);
    expect(canStep(room, { x: 1, y: 1 }, { x: 2, y: 1 }, { isOccupied: (c) => occupied.has(`${c.x},${c.y}`) })).toBe(false);
  });

  it('refuses to climb more than one elevation band', () => {
    const cliff = Grid.fromAscii(['...'], ['003']);
    expect(canStep(cliff, { x: 1, y: 0 }, { x: 2, y: 0 })).toBe(false);
    expect(canStep(cliff, { x: 0, y: 0 }, { x: 1, y: 0 })).toBe(true);
  });
});

describe('terrain destruction', () => {
  it('collapses a crate into rubble once its integrity is spent', () => {
    const grid = Grid.fromAscii(['.x.']);
    expect(grid.damageTerrain({ x: 1, y: 0 }, 5)).toBeNull();
    expect(grid.damageTerrain({ x: 1, y: 0 }, 20)).toBe('rubble');
    expect(grid.coverAt({ x: 1, y: 0 })).toBe('half');
    expect(grid.blocksMove({ x: 1, y: 0 })).toBe(false);
  });

  it('leaves indestructible walls alone', () => {
    const grid = Grid.fromAscii(['.#.']);
    expect(grid.damageTerrain({ x: 1, y: 0 }, 9999)).toBeNull();
    expect(grid.blocksMove({ x: 1, y: 0 })).toBe(true);
  });
});
