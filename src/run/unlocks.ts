import type { ElementKind } from '../spells/elements';

export interface UnlockLedger {
  /** Elemental archetypes available at the start of a run. */
  readonly archetypes: Set<ElementKind>;
  /** Socket budget the starting focus provides. */
  baseSockets: number;
  /** Research nodes purchased with knowledge carried out of failed runs. */
  readonly research: Set<string>;
  runsCompleted: number;
  deepestLayer: number;
}

export function newLedger(): UnlockLedger {
  return {
    archetypes: new Set<ElementKind>(['kinetic', 'pyro']),
    baseSockets: 3,
    research: new Set<string>(),
    runsCompleted: 0,
    deepestLayer: 0,
  };
}

export const RESEARCH_COSTS: Readonly<Record<string, number>> = {
  'socket.fourth': 3,
  'socket.fifth': 6,
  'archetype.cryo': 2,
  'archetype.voltage': 3,
  'archetype.toxic': 3,
  'archetype.radiant': 5,
  'archetype.void': 8,
  'entropy.capacity': 4,
};

/**
 * Apply a purchased research node.
 *
 * Permadeath only works as a loop if a failed run still moves something
 * forward. Knowledge is that something: it is spent here, and it is the only
 * thing that survives a death.
 */
export function applyResearch(ledger: UnlockLedger, node: string): boolean {
  if (ledger.research.has(node)) return false;
  if (!(node in RESEARCH_COSTS)) return false;
  ledger.research.add(node);

  if (node === 'socket.fourth') ledger.baseSockets = Math.max(ledger.baseSockets, 4);
  if (node === 'socket.fifth') ledger.baseSockets = Math.max(ledger.baseSockets, 5);
  if (node.startsWith('archetype.')) {
    ledger.archetypes.add(node.slice('archetype.'.length) as ElementKind);
  }
  return true;
}
