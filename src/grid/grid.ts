import { coordKey, type Coord } from './coords';
import { makeNode, terrainTraits, type CoverKind, type GridNode, type TerrainKind } from './gridNode';
import { surfaceTraits, type SurfaceLayer } from '../surfaces/surface';
import { SquareTopology, type GridTopology } from './topology';

const ASCII_TERRAIN: Readonly<Record<string, TerrainKind>> = {
  '.': 'floor',
  '#': 'wall',
  ',': 'rubble',
  '"': 'foliage',
  x: 'crate',
  O: 'pit',
};

const TERRAIN_ASCII: Readonly<Record<TerrainKind, string>> = {
  floor: '.',
  wall: '#',
  rubble: ',',
  foliage: '"',
  crate: 'x',
  pit: 'O',
};

export class Grid {
  readonly topology: GridTopology;
  private readonly nodes: GridNode[];

  constructor(
    readonly width: number,
    readonly height: number,
    topology: GridTopology = SquareTopology,
  ) {
    this.topology = topology;
    this.nodes = new Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        this.nodes[y * width + x] = makeNode({ x, y });
      }
    }
  }

  /**
   * Build a board from an ASCII map. Test fixtures and demo scenarios are both
   * written this way — a wrong map is then visible at a glance in the source.
   *
   * Legend: `.` floor  `#` wall  `,` rubble  `"` foliage  `x` crate  `O` pit
   * `elevation` is an optional parallel block of single digits.
   */
  static fromAscii(rows: readonly string[], elevation?: readonly string[]): Grid {
    if (rows.length === 0) throw new Error('Grid.fromAscii needs at least one row');
    const height = rows.length;
    const width = rows[0]!.length;
    for (const row of rows) {
      if (row.length !== width) throw new Error(`Ragged ASCII map: expected width ${width}, got ${row.length}`);
    }

    const grid = new Grid(width, height);
    for (let y = 0; y < height; y++) {
      const row = rows[y]!;
      for (let x = 0; x < width; x++) {
        const glyph = row[x]!;
        const terrain = ASCII_TERRAIN[glyph];
        if (!terrain) throw new Error(`Unknown terrain glyph '${glyph}' at (${x},${y})`);
        const node = grid.at({ x, y });
        node.terrain = terrain;
        node.integrity = terrainTraits(terrain).integrity;
        if (elevation) {
          const value = elevation[y]?.[x];
          node.elevation = value === undefined || value === ' ' ? 0 : Number(value);
        }
      }
    }
    return grid;
  }

  inBounds(c: Coord): boolean {
    return c.x >= 0 && c.y >= 0 && c.x < this.width && c.y < this.height;
  }

  get(c: Coord): GridNode | undefined {
    return this.inBounds(c) ? this.nodes[c.y * this.width + c.x] : undefined;
  }

  /** Throws when out of bounds — use for coordinates already known to be valid. */
  at(c: Coord): GridNode {
    const node = this.get(c);
    if (!node) throw new Error(`Coordinate out of bounds: ${coordKey(c)}`);
    return node;
  }

  all(): readonly GridNode[] {
    return this.nodes;
  }

  neighbors(c: Coord): GridNode[] {
    const out: GridNode[] = [];
    for (const n of this.topology.neighbors(c)) {
      const node = this.get(n);
      if (node) out.push(node);
    }
    return out;
  }

  blocksMove(c: Coord): boolean {
    const node = this.get(c);
    return !node || terrainTraits(node.terrain).blocksMove;
  }

  blocksLineOfSight(c: Coord): boolean {
    const node = this.get(c);
    if (!node) return true;
    if (terrainTraits(node.terrain).blocksLineOfSight) return true;
    return node.surface !== null && surfaceTraits(node.surface.kind).blocksLineOfSight;
  }

  coverAt(c: Coord): CoverKind {
    const node = this.get(c);
    return node ? terrainTraits(node.terrain).cover : 'full';
  }

  elevationAt(c: Coord): number {
    return this.get(c)?.elevation ?? 0;
  }

  isFlammable(c: Coord): boolean {
    const node = this.get(c);
    if (!node) return false;
    if (terrainTraits(node.terrain).flammable) return true;
    return node.surface !== null && surfaceTraits(node.surface.kind).flammable;
  }

  setSurface(c: Coord, surface: SurfaceLayer | null): void {
    const node = this.get(c);
    if (node) node.surface = surface;
  }

  surfaceAt(c: Coord): SurfaceLayer | null {
    return this.get(c)?.surface ?? null;
  }

  /**
   * Apply damage to destructible terrain.
   * Returns the terrain it collapsed into, or `null` if it survived / is indestructible.
   */
  damageTerrain(c: Coord, amount: number): TerrainKind | null {
    const node = this.get(c);
    if (!node || node.integrity === null) return null;
    node.integrity -= amount;
    if (node.integrity > 0) return null;
    const into = terrainTraits(node.terrain).destroyedInto ?? 'floor';
    node.terrain = into;
    node.integrity = terrainTraits(into).integrity;
    return into;
  }

  toAscii(): string[] {
    const rows: string[] = [];
    for (let y = 0; y < this.height; y++) {
      let row = '';
      for (let x = 0; x < this.width; x++) row += TERRAIN_ASCII[this.at({ x, y }).terrain];
      rows.push(row);
    }
    return rows;
  }
}
