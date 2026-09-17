import { Rng } from '../core/rng';
import { generateNodeMap, nodeById, type MapNode, type NodeMap } from './nodeMap';
import { rollLoot, type LootItem } from './loot';
import type { UnlockLedger } from './unlocks';

export interface RunState {
  readonly seed: number | string;
  readonly map: NodeMap;
  /** Current node id, or `null` before the first choice. */
  current: number | null;
  readonly visited: number[];
  readonly inventory: LootItem[];
  health: number;
  maxHealth: number;
  /** Knowledge banked this run; spent on research after death or victory. */
  knowledge: number;
  status: 'in_progress' | 'dead' | 'victorious';
}

export interface RunOptions {
  readonly maxHealth?: number;
  readonly layers?: number;
}

export function startRun(seed: number | string, ledger: UnlockLedger, options: RunOptions = {}): RunState {
  const rng = new Rng(seed).fork('map');
  return {
    seed,
    map: generateNodeMap(rng, { layers: options.layers ?? 7 }),
    current: null,
    visited: [],
    inventory: [{ kind: 'focus', sockets: ledger.baseSockets }],
    health: options.maxHealth ?? 60,
    maxHealth: options.maxHealth ?? 60,
    knowledge: 0,
    status: 'in_progress',
  };
}

/** Node ids the player may legally travel to right now. */
export function availableMoves(run: RunState): number[] {
  if (run.status !== 'in_progress') return [];
  if (run.current === null) return [...run.map.entry];
  return nodeById(run.map, run.current)?.next ?? [];
}

export interface NodeResolution {
  readonly node: MapNode;
  readonly loot: LootItem[];
}

/**
 * Travel to a node and resolve it.
 *
 * Only the reward side is modelled here; the encounter itself is the combat
 * layer's job. This keeps the run shell testable without standing up a battle.
 */
export function enterNode(run: RunState, nodeId: number): NodeResolution | null {
  if (!availableMoves(run).includes(nodeId)) return null;
  const node = nodeById(run.map, nodeId);
  if (!node) return null;

  run.current = nodeId;
  run.visited.push(nodeId);

  const rng = new Rng(`${run.seed}:loot:${nodeId}`);
  const loot = rollLoot(rng, node.kind);
  run.inventory.push(...loot);
  run.knowledge += node.kind === 'boss' ? 5 : node.kind === 'elite' ? 2 : 1;

  if (node.kind === 'rest') run.health = Math.min(run.maxHealth, run.health + 20);
  if (node.kind === 'boss') run.status = 'victorious';

  return { node, loot };
}

/** Permadeath. The run is gone; the ledger is what carries forward. */
export function endRun(run: RunState, ledger: UnlockLedger, died: boolean): UnlockLedger {
  run.status = died ? 'dead' : 'victorious';
  const deepest = run.visited
    .map((id) => nodeById(run.map, id)?.layer ?? 0)
    .reduce((max, layer) => Math.max(max, layer), 0);

  ledger.deepestLayer = Math.max(ledger.deepestLayer, deepest);
  if (!died) ledger.runsCompleted += 1;
  return ledger;
}
