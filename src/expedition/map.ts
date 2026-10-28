import { Rng } from '../core/rng';
import type { FolioMap, MapNode, NodeKind } from './types';

/**
 * The Folio map (GAME_DESIGN.md §4.1): seven layers — an entry fight, five
 * layers of choice, and the Warden. Generated from a seed, then checked
 * against the design's path rules; a seed that fails tries again with the
 * next attempt number, so every seed still yields exactly one map.
 */

export const FOLIO_LAYERS = 7;
const MIN_WIDTH = 2;
const MAX_WIDTH = 4;
const MAX_ATTEMPTS = 500;
/** Along any path, you are never more than this many layers from a Scriptorium (or the entry, or the Warden). */
export const SCRIPTORIUM_SPACING = 3;

/** §4.1 weights for the node kinds this slice has. Merchant and Experiment are deferred (§9.1). */
const CHOICE_WEIGHTS: readonly { item: NodeKind; weight: number }[] = [
  { item: 'skirmish', weight: 40 },
  { item: 'discovery', weight: 15 },
  { item: 'scriptorium', weight: 12 },
  { item: 'elite', weight: 10 },
];

export function generateMap(seed: string): FolioMap {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const map = buildMap(new Rng(`${seed}::map:${attempt}`));
    if (validateMap(map).length === 0) return map;
  }
  throw new Error(`No Folio map for seed '${seed}' satisfied the path rules in ${MAX_ATTEMPTS} attempts`);
}

const nodeId = (layer: number, column: number): string => `${layer}-${column}`;

function buildMap(rng: Rng): FolioMap {
  const widths = Array.from({ length: FOLIO_LAYERS }, (_, layer) => (layer === 0 || layer === FOLIO_LAYERS - 1 ? 1 : rng.range(MIN_WIDTH, MAX_WIDTH)));
  const nodes: MapNode[] = [];
  widths.forEach((width, layer) => {
    for (let column = 0; column < width; column++) {
      nodes.push({ id: nodeId(layer, column), layer, column, kind: kindFor(rng, layer), next: [] });
    }
  });
  for (let layer = 0; layer < FOLIO_LAYERS - 1; layer++) {
    for (const [from, to] of staircase(rng, widths[layer]!, widths[layer + 1]!)) {
      nodes.find((n) => n.id === nodeId(layer, from))!.next.push(nodeId(layer + 1, to));
    }
  }
  return { layers: FOLIO_LAYERS, nodes };
}

function kindFor(rng: Rng, layer: number): NodeKind {
  if (layer === 0) return 'skirmish';
  if (layer === FOLIO_LAYERS - 1) return 'warden';
  const weights = layer === 1 ? CHOICE_WEIGHTS.filter((w) => w.item !== 'elite') : CHOICE_WEIGHTS;
  return rng.weighted(weights);
}

/**
 * Connect two layers left to right without crossings: walk both columns
 * forward together, sometimes stepping one side, sometimes both. Every node
 * gets at least one edge in and one out.
 */
function staircase(rng: Rng, from: number, to: number): [number, number][] {
  const edges: [number, number][] = [[0, 0]];
  let i = 0;
  let j = 0;
  while (i < from - 1 || j < to - 1) {
    const step = i === from - 1 ? 'to' : j === to - 1 ? 'from' : rng.pick(['from', 'to', 'both'] as const);
    if (step !== 'to') i += 1;
    if (step !== 'from') j += 1;
    edges.push([i, j]);
  }
  return edges;
}

// ------------------------------------------------------------- validation

export const nodeById = (map: FolioMap, id: string): MapNode => {
  const node = map.nodes.find((n) => n.id === id);
  if (!node) throw new Error(`No node '${id}' on this map`);
  return node;
};

export const entryNode = (map: FolioMap): MapNode => map.nodes.find((n) => n.layer === 0)!;

/** Every route from the entry to the Warden. Maps are small enough to list them all. */
export function allPaths(map: FolioMap): MapNode[][] {
  const out: MapNode[][] = [];
  const walk = (node: MapNode, path: MapNode[]): void => {
    const here = [...path, node];
    if (node.next.length === 0) out.push(here);
    for (const id of node.next) walk(nodeById(map, id), here);
  };
  walk(entryNode(map), []);
  return out;
}

/** The design's map rules (§4.1). Returns what is wrong; empty means the map is legal. */
export function validateMap(map: FolioMap): string[] {
  const problems: string[] = [];
  const last = map.layers - 1;

  for (let layer = 0; layer < last; layer++) {
    const edges = map.nodes
      .filter((n) => n.layer === layer)
      .flatMap((n) => n.next.map((to) => [n.column, nodeById(map, to).column] as const));
    for (const [a, b] of edges) {
      for (const [c, d] of edges) {
        if ((a < c && b > d) || (a > c && b < d)) problems.push(`edges cross between layers ${layer} and ${layer + 1}`);
      }
    }
  }

  const reachable = new Set(allPaths(map).flat().map((n) => n.id));
  for (const node of map.nodes) {
    if (!reachable.has(node.id)) problems.push(`${node.id} cannot be reached from the entry`);
    if (node.kind === 'elite' && node.layer === 1) problems.push(`${node.id}: an Elite on layer 1`);
    if (node.layer < last && node.next.length === 0) problems.push(`${node.id} is a dead end`);
  }

  for (const path of allPaths(map)) {
    const route = path.map((n) => n.id).join(' → ');
    for (let i = 1; i < path.length; i++) {
      if (path[i]!.kind === 'elite' && path[i - 1]!.kind === 'elite') problems.push(`back-to-back Elites on ${route}`);
    }
    const stops = [0, ...path.filter((n) => n.kind === 'scriptorium').map((n) => n.layer), last];
    for (let i = 1; i < stops.length; i++) {
      if (stops[i]! - stops[i - 1]! > SCRIPTORIUM_SPACING) {
        problems.push(`more than ${SCRIPTORIUM_SPACING} layers without a Scriptorium on ${route}`);
        break;
      }
    }
  }
  return [...new Set(problems)];
}

/** The nodes you may walk to next: the entry to begin with, afterwards whatever your node leads to. */
export function choices(map: FolioMap, position: string | null): MapNode[] {
  if (position === null) return [entryNode(map)];
  return nodeById(map, position).next.map((id) => nodeById(map, id));
}
