import { Registry, type CostDelta, type ModifierDefinition } from '../spells/registries';
import { effectWeight } from '../spells/effects';
import type { ModifierKind, ModifierNode } from '../spells/nodes';

/** Guards against a `ModifierNode` of the wrong kind reaching a cost function. */
function expect<K extends ModifierKind>(node: ModifierNode, kind: K): Extract<ModifierNode, { kind: K }> {
  if (node.kind !== kind) throw new Error(`Expected modifier '${kind}', got '${node.kind}'`);
  return node as Extract<ModifierNode, { kind: K }>;
}

const MODIFIERS: readonly ModifierDefinition[] = [
  {
    kind: 'fork',
    name: 'Fork',
    cost: (node): CostDelta => {
      const { count } = expect(node, 'fork');
      // Superlinear: each extra vector multiplies total output, so it must
      // multiply total cost too or forking dominates every build.
      return { manaFlat: 3 * count, manaMult: 1 + 0.12 * count, entropyFlat: 2 * count, powerMult: 1 / (1 + 0.25 * (count - 1)) };
    },
    sockets: (node) => Math.max(1, Math.ceil(expect(node, 'fork').count / 2)),
  },
  {
    kind: 'bounce',
    name: 'Bounce',
    cost: (node): CostDelta => {
      const { count } = expect(node, 'bounce');
      return { manaFlat: 2 * count, entropyFlat: 1 * count, rangeFlat: count };
    },
    sockets: () => 1,
  },
  {
    kind: 'homing',
    name: 'Homing',
    cost: (node): CostDelta => {
      const { strength } = expect(node, 'homing');
      return { manaFlat: 4 * strength, manaMult: 1 + 0.15 * strength, entropyFlat: 3 * strength };
    },
    sockets: () => 1,
  },
  {
    kind: 'pierce',
    name: 'Pierce',
    cost: (node): CostDelta => {
      const { count } = expect(node, 'pierce');
      return { manaFlat: 2.5 * count, entropyFlat: 1.5 * count, powerMult: 1 - 0.05 * count };
    },
    sockets: () => 1,
  },
  {
    kind: 'delay',
    name: 'Delay',
    cost: (node): CostDelta => {
      const { rounds } = expect(node, 'delay');
      // A delay is a discount: the payload is easier to hold than to throw,
      // but the opponent gets a turn to walk out of it.
      return { manaFlat: -1.5 * rounds, entropyFlat: -1 * rounds, powerMult: 1 + 0.15 * rounds, cooldownFlat: rounds };
    },
    sockets: () => 1,
  },
  {
    kind: 'gravity_pull',
    name: 'Gravity Pull',
    cost: (node): CostDelta => {
      const { radius, distance } = expect(node, 'gravity_pull');
      return { manaFlat: 3 + 2 * radius + 1.5 * distance, entropyFlat: 2 + 1.5 * radius, radiusFlat: 0 };
    },
    sockets: () => 2,
  },
  {
    kind: 'trigger',
    name: 'Trigger',
    cost: (node): CostDelta => {
      const { effect, on } = expect(node, 'trigger');
      const weight = effectWeight(effect);
      // `on_kill` is conditional on actually killing something, so it is cheap.
      const conditionality = on === 'on_kill' ? 0.45 : on === 'on_expire' ? 0.8 : 1;
      return { manaFlat: weight * 0.5 * conditionality, entropyFlat: weight * 0.3 * conditionality };
    },
    sockets: () => 1,
  },
  {
    kind: 'conditional',
    name: 'Conditional',
    cost: (node): CostDelta => {
      const { then, otherwise } = expect(node, 'conditional');
      const weight = effectWeight(then) + (otherwise ? effectWeight(otherwise) : 0);
      return { manaFlat: weight * 0.35, entropyFlat: weight * 0.25 };
    },
    sockets: () => 1,
  },
];

export const modifierRegistry = new Registry<ModifierKind, ModifierDefinition>(MODIFIERS);
