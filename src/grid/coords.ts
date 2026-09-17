export interface Coord {
  readonly x: number;
  readonly y: number;
}

export interface Direction {
  readonly dx: number;
  readonly dy: number;
}

export const coord = (x: number, y: number): Coord => ({ x, y });

export const coordKey = (c: Coord): string => `${c.x},${c.y}`;

export const coordFromKey = (key: string): Coord => {
  const [x, y] = key.split(',');
  return { x: Number(x), y: Number(y) };
};

export const coordEquals = (a: Coord, b: Coord): boolean => a.x === b.x && a.y === b.y;

export const addCoord = (c: Coord, d: Direction): Coord => ({ x: c.x + d.dx, y: c.y + d.dy });

export const chebyshev = (a: Coord, b: Coord): number =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export const manhattan = (a: Coord, b: Coord): number =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export const euclidean = (a: Coord, b: Coord): number => Math.hypot(a.x - b.x, a.y - b.y);

export const DIRECTIONS_8: readonly Direction[] = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 1, dy: 1 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: -1, dy: -1 },
];

export const DIRECTIONS_4: readonly Direction[] = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];

/**
 * Snap the vector a->b onto one of the eight grid directions.
 * Projectiles travel along grid directions; sub-tile trajectories would buy
 * precision the tactical layer never uses.
 */
export function directionTowards(from: Coord, to: Coord): Direction {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return { dx: 0, dy: -1 };
  const angle = Math.atan2(dy, dx);
  const octant = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  // Octant 0 is +x; DIRECTIONS_8 starts at -y, so rotate by two steps.
  return DIRECTIONS_8[(octant + 2) % 8]!;
}

export function reflect(direction: Direction, axis: 'x' | 'y' | 'both'): Direction {
  switch (axis) {
    case 'x':
      return { dx: -direction.dx, dy: direction.dy };
    case 'y':
      return { dx: direction.dx, dy: -direction.dy };
    case 'both':
      return { dx: -direction.dx, dy: -direction.dy };
  }
}

/**
 * Supercover line: every tile the segment passes through, including the tiles
 * clipped at diagonal crossings. Standard Bresenham lets projectiles slip
 * between two diagonally-touching walls, which players read as a bug.
 */
export function lineTiles(from: Coord, to: Coord): Coord[] {
  const tiles: Coord[] = [];
  let x = from.x;
  let y = from.y;
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  const sx = to.x > from.x ? 1 : -1;
  const sy = to.y > from.y ? 1 : -1;

  tiles.push({ x, y });
  if (dx === 0 && dy === 0) return tiles;

  let error = dx - dy;
  while (x !== to.x || y !== to.y) {
    const doubled = error * 2;
    if (doubled > -dy && doubled < dx) {
      // Exact diagonal crossing: include both orthogonal neighbours.
      error += dx;
      error -= dy;
      x += sx;
      y += sy;
      tiles.push({ x: x - sx, y });
      tiles.push({ x, y: y - sy });
    } else if (doubled > -dy) {
      error -= dy;
      x += sx;
    } else {
      error += dx;
      y += sy;
    }
    tiles.push({ x, y });
  }
  return tiles;
}

/** All tiles at exactly Chebyshev distance `radius` from centre. */
export function ring(center: Coord, radius: number): Coord[] {
  if (radius <= 0) return [{ ...center }];
  const out: Coord[] = [];
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === radius) {
        out.push({ x: center.x + dx, y: center.y + dy });
      }
    }
  }
  return out;
}

/** All tiles within Chebyshev distance `radius`, centre included, nearest first. */
export function disc(center: Coord, radius: number): Coord[] {
  const out: Coord[] = [];
  for (let r = 0; r <= radius; r++) out.push(...ring(center, r));
  return out;
}
