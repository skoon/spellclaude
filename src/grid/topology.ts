import {
  chebyshev,
  disc,
  lineTiles,
  ring,
  DIRECTIONS_8,
  type Coord,
  type Direction,
} from './coords';

/**
 * Adjacency/metric strategy for the board.
 *
 * Only `SquareTopology` is implemented. A hex implementation drops in here
 * without touching LoS callers, spell shapes or the AI — but it is not written,
 * and nothing in this codebase pretends otherwise.
 */
export interface GridTopology {
  readonly id: 'square' | 'hex';
  directions(): readonly Direction[];
  neighbors(c: Coord): Coord[];
  distance(a: Coord, b: Coord): number;
  line(a: Coord, b: Coord): Coord[];
  ring(center: Coord, radius: number): Coord[];
  disc(center: Coord, radius: number): Coord[];
}

export const SquareTopology: GridTopology = {
  id: 'square',
  directions: () => DIRECTIONS_8,
  neighbors: (c) => DIRECTIONS_8.map((d) => ({ x: c.x + d.dx, y: c.y + d.dy })),
  distance: chebyshev,
  line: lineTiles,
  ring,
  disc,
};
