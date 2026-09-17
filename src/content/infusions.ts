import { Registry, type CostDelta, type InfusionDefinition } from '../spells/registries';
import type { InfusionKind, InfusionNode } from '../spells/nodes';

/**
 * Infusions are pure trade-offs. Each one makes the spell strictly better along
 * one axis and strictly worse along another, so there is no dominant choice and
 * the interesting decision is which resource you are currently short of.
 */
const INFUSIONS: readonly InfusionDefinition[] = [
  {
    kind: 'overcharge',
    name: 'Overcharge',
    description: 'More raw power, paid for in entropy.',
    cost: (node: InfusionNode): CostDelta => ({
      powerMult: 1 + 0.3 * node.magnitude,
      entropyMult: 1 + 0.45 * node.magnitude,
    }),
  },
  {
    kind: 'efficient',
    name: 'Efficient',
    description: 'Cheaper to cast, slower to come back.',
    cost: (node: InfusionNode): CostDelta => ({
      manaMult: 1 - 0.22 * node.magnitude,
      cooldownFlat: 1 * node.magnitude,
    }),
  },
  {
    kind: 'long_barrel',
    name: 'Long Barrel',
    description: 'Reach further for a mana premium.',
    cost: (node: InfusionNode): CostDelta => ({
      rangeFlat: 3 * node.magnitude,
      manaMult: 1 + 0.18 * node.magnitude,
    }),
  },
  {
    kind: 'safeguard',
    name: 'Safeguard',
    description: 'Will not touch your own side. Costs mana and bite.',
    cost: (node: InfusionNode): CostDelta => ({
      manaMult: 1 + 0.25 * node.magnitude,
      powerMult: 1 - 0.08 * node.magnitude,
    }),
    flags: () => ({ friendlyFire: false }),
  },
  {
    kind: 'volatile',
    name: 'Volatile',
    description: 'Fires again sooner; the entropy is unpredictable.',
    cost: (node: InfusionNode): CostDelta => ({
      cooldownFlat: -1 * node.magnitude,
      entropyMult: 1 + 0.6 * node.magnitude,
    }),
  },
];

export const infusionRegistry = new Registry<InfusionKind, InfusionDefinition>(INFUSIONS);
