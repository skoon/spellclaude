import { Rng } from '../core/rng';
import type { FolioMap, MapNode, NodeKind } from './types';

/**
 * The Folio map (GAME_DESIGN.md §4.1): eleven layers — an entry fight, nine
 * layers of choice, and the Warden. Built from a seed, then repaired layer by
 * layer so every path keeps the design's rules (a Scriptorium in reach, one
 * Merchant at most, no Elites back to back). The attempt loop stays as a
 * guard: a map that still fails validation is rebuilt from the next attempt.
 */

export const FOLIO_LAYERS = 11;
const MIN_WIDTH = 3;
const MAX_WIDTH = 5;
const MAX_ATTEMPTS = 50;
/**
 * The chance each node tries for an extra link on each side, on top of the
 * staircase. Links that never cross can number at most the two layers' widths
 * less one, so a little under half the nodes can fork; this gets close to that.
 */
const EXTRA_LINK_CHANCE = 0.85;
/**
 * Along any path, you are never more than this many layers from a Scriptorium
 * (or the entry, or the Warden). 4 rather than §4.1's 3: over eleven layers, 3
 * would turn a third of every route into Scriptoriums.
 */
export const SCRIPTORIUM_SPACING = 4;

/** §4.1 weights. Experiment is still deferred (§9.1); the Sealed Cache is M7's. */
const CHOICE_WEIGHTS: readonly { item: NodeKind; weight: number }[] = [
  { item: 'skirmish', weight: 40 },
  { item: 'discovery', weight: 15 },
  // Low because the repair adds every Scriptorium the spacing rule needs; most come from there.
  { item: 'scriptorium', weight: 4 },
  { item: 'elite', weight: 10 },
  { item: 'merchant', weight: 8 },
  { item: 'cache', weight: 8 },
];

/** Nothing to buy and nothing to guard on layer 1: no Elite, no Merchant. */
const FIRST_CHOICE = CHOICE_WEIGHTS.filter((w) => w.item !== 'elite' && w.item !== 'merchant');

/** Places where your route stops for a Scriptorium, for the spacing rule. */
const isStop = (n: MapNode, last: number): boolean => n.layer === 0 || n.layer === last || n.kind === 'scriptorium';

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
    const edges = withExtraLinks(rng, staircase(rng, widths[layer]!, widths[layer + 1]!), widths[layer]!, widths[layer + 1]!);
    for (const [from, to] of edges) {
      nodes.find((n) => n.id === nodeId(layer, from))!.next.push(nodeId(layer + 1, to));
    }
  }
  for (const node of nodes) node.next.sort();
  const map = { layers: FOLIO_LAYERS, nodes };
  repair(map);
  return map;
}

function kindFor(rng: Rng, layer: number): NodeKind {
  if (layer === 0) return 'skirmish';
  if (layer === FOLIO_LAYERS - 1) return 'warden';
  return rng.weighted(layer === 1 ? FIRST_CHOICE : CHOICE_WEIGHTS);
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

const crosses = ([a, b]: readonly [number, number], [c, d]: readonly [number, number]): boolean => (a < c && b > d) || (a > c && b < d);

/** More ways on: each node may reach one column further to either side, kept only if the link crosses nothing. */
function withExtraLinks(rng: Rng, edges: [number, number][], from: number, to: number): [number, number][] {
  const out = [...edges];
  for (let i = 0; i < from; i++) {
    for (const side of [-1, 1] as const) {
      if (!rng.chance(EXTRA_LINK_CHANCE)) continue;
      const reach = out.filter(([a]) => a === i).map(([, b]) => b);
      const j = side < 0 ? Math.min(...reach) - 1 : Math.max(...reach) + 1;
      if (j < 0 || j >= to || out.some((e) => crosses(e, [i, j]))) continue;
      out.push([i, j]);
    }
  }
  return out;
}

/** What the worst path arriving at each node has been through: layers since a stop, Merchants met, and whether an Elite came just before. */
interface Arrival {
  readonly sinceStop: number;
  readonly merchants: number;
  readonly afterElite: boolean;
}

function predecessors(map: FolioMap): Map<string, MapNode[]> {
  const into = new Map<string, MapNode[]>(map.nodes.map((n) => [n.id, []]));
  for (const node of map.nodes) for (const id of node.next) into.get(id)!.push(node);
  return into;
}

/** Fold every path into one pass over the layers: each node sees the worst of what reaches it. */
function arrivals(map: FolioMap, visit?: (node: MapNode, arrival: Arrival) => void): Map<string, Arrival> {
  const into = predecessors(map);
  const last = map.layers - 1;
  const seen = new Map<string, Arrival>();
  for (const node of [...map.nodes].sort((a, b) => a.layer - b.layer)) {
    const before = into.get(node.id)!.map((p) => ({ from: p, at: seen.get(p.id)! }));
    const arrival: Arrival = {
      sinceStop: Math.max(0, ...before.map((b) => b.at.sinceStop + 1)),
      merchants: Math.max(0, ...before.map((b) => b.at.merchants)),
      afterElite: before.some((b) => b.from.kind === 'elite'),
    };
    visit?.(node, arrival);
    seen.set(node.id, {
      sinceStop: isStop(node, last) ? 0 : arrival.sinceStop,
      merchants: arrival.merchants + (node.kind === 'merchant' ? 1 : 0),
      afterElite: arrival.afterElite,
    });
  }
  return seen;
}

/**
 * Bend a rolled map to the rules, front to back: a node that would leave a
 * path too long without a Scriptorium becomes one; a second Merchant on a
 * path, or an Elite straight after an Elite, becomes a Skirmish.
 */
function repair(map: FolioMap): void {
  const last = map.layers - 1;
  arrivals(map, (node, arrival) => {
    if (node.layer === 0 || node.layer === last) return;
    if (node.kind === 'merchant' && arrival.merchants >= 1) node.kind = 'skirmish';
    if (node.kind === 'elite' && arrival.afterElite) node.kind = 'skirmish';
    if (arrival.sinceStop >= SCRIPTORIUM_SPACING) node.kind = 'scriptorium';
  });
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
    if (node.kind === 'merchant' && node.layer === 1) problems.push(`${node.id}: a Merchant on layer 1`);
    if (node.layer < last && node.next.length === 0) problems.push(`${node.id} is a dead end`);
  }

  arrivals(map, (node, arrival) => {
    if (node.kind === 'elite' && arrival.afterElite) problems.push(`back-to-back Elites into ${node.id}`);
    if (node.kind === 'merchant' && arrival.merchants >= 1) problems.push(`more than one Merchant on a path into ${node.id}`);
    if (!isStop(node, last) && arrival.sinceStop >= SCRIPTORIUM_SPACING) {
      problems.push(`more than ${SCRIPTORIUM_SPACING} layers without a Scriptorium on a path into ${node.id}`);
    }
  });
  return [...new Set(problems)];
}

/** The nodes you may walk to next: the entry to begin with, afterwards whatever your node leads to. */
export function choices(map: FolioMap, position: string | null): MapNode[] {
  if (position === null) return [entryNode(map)];
  return nodeById(map, position).next.map((id) => nodeById(map, id));
}
