import type { Rng } from '../core/rng';

export type NodeKind = 'combat' | 'elite' | 'anomaly' | 'workshop' | 'rest' | 'boss';

export interface MapNode {
  readonly id: number;
  readonly layer: number;
  readonly column: number;
  readonly kind: NodeKind;
  /** Ids of nodes reachable from here. */
  readonly next: number[];
}

export interface NodeMap {
  readonly layers: number;
  readonly nodes: readonly MapNode[];
  /** Entry points on layer 0. */
  readonly entry: readonly number[];
}

export interface NodeMapOptions {
  readonly layers?: number;
  readonly minWidth?: number;
  readonly maxWidth?: number;
}

const WEIGHTS: readonly { item: NodeKind; weight: number }[] = [
  { item: 'combat', weight: 50 },
  { item: 'elite', weight: 12 },
  { item: 'anomaly', weight: 14 },
  { item: 'workshop', weight: 16 },
  { item: 'rest', weight: 8 },
];

/**
 * Branching route map.
 *
 * Edges never cross: a node only connects to neighbours at or beside its own
 * column index. Crossed edges are unreadable on a map screen, and a route the
 * player cannot trace by eye is not a choice, it is a lottery.
 */
export function generateNodeMap(rng: Rng, options: NodeMapOptions = {}): NodeMap {
  const layers = options.layers ?? 7;
  const minWidth = options.minWidth ?? 2;
  const maxWidth = options.maxWidth ?? 4;

  const nodes: MapNode[] = [];
  const byLayer: MapNode[][] = [];
  let nextId = 0;

  for (let layer = 0; layer < layers; layer++) {
    const isBossLayer = layer === layers - 1;
    const width = isBossLayer ? 1 : rng.range(minWidth, maxWidth);
    const row: MapNode[] = [];

    for (let column = 0; column < width; column++) {
      const kind: NodeKind = isBossLayer
        ? 'boss'
        : layer === 0
          ? 'combat'
          : rng.weighted(WEIGHTS);
      const node: MapNode = { id: nextId++, layer, column, kind, next: [] };
      row.push(node);
      nodes.push(node);
    }
    byLayer.push(row);
  }

  for (let layer = 0; layer < layers - 1; layer++) {
    const current = byLayer[layer]!;
    const upcoming = byLayer[layer + 1]!;

    for (const node of current) {
      // Map this node's column onto the next layer's width, then branch locally.
      const projected = Math.round((node.column / Math.max(1, current.length - 1)) * (upcoming.length - 1));
      const anchor = Number.isFinite(projected) ? projected : 0;
      const branches = rng.range(1, 2);

      for (let i = 0; i < branches; i++) {
        const index = Math.min(upcoming.length - 1, Math.max(0, anchor + (i === 0 ? 0 : rng.pick([-1, 1]))));
        const candidate = upcoming[index]!;
        if (!node.next.includes(candidate.id)) node.next.push(candidate.id);
      }
      node.next.sort((a, b) => a - b);
    }

    // Guarantee reachability: every node on the next layer needs a parent.
    for (const candidate of upcoming) {
      const hasParent = current.some((node) => node.next.includes(candidate.id));
      if (hasParent) continue;
      const projected = Math.round((candidate.column / Math.max(1, upcoming.length - 1)) * (current.length - 1));
      const parent = current[Math.min(current.length - 1, Math.max(0, projected))]!;
      parent.next.push(candidate.id);
      parent.next.sort((a, b) => a - b);
    }
  }

  return { layers, nodes, entry: byLayer[0]!.map((node) => node.id) };
}

export function nodeById(map: NodeMap, id: number): MapNode | undefined {
  return map.nodes.find((node) => node.id === id);
}

/** Every node id reachable from the entry layer. Used by the connectivity test. */
export function reachableNodes(map: NodeMap): Set<number> {
  const seen = new Set<number>(map.entry);
  const queue = [...map.entry];
  while (queue.length > 0) {
    const current = nodeById(map, queue.shift()!);
    if (!current) continue;
    for (const next of current.next) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}
