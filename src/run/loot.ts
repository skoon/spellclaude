import type { Rng } from '../core/rng';
import type { ElementKind } from '../spells/elements';
import type { InfusionKind, ModifierKind, ShapeKind } from '../spells/nodes';
import type { NodeKind } from './nodeMap';

export type LootItem =
  /** A raw glyph: one shape the player can build around. */
  | { readonly kind: 'shape_glyph'; readonly shape: ShapeKind }
  /** An essence: one element. */
  | { readonly kind: 'essence'; readonly element: ElementKind }
  /** A catalyst: one behavioural modifier. */
  | { readonly kind: 'catalyst'; readonly modifier: ModifierKind }
  /** An infuser: one meta-parameter trade. */
  | { readonly kind: 'infuser'; readonly infusion: InfusionKind }
  /** A focus: raises the socket budget a matrix can hold. */
  | { readonly kind: 'focus'; readonly sockets: number };

const SHAPES: readonly ShapeKind[] = ['projectile', 'beam', 'burst', 'remote_mine', 'lingering_zone', 'chain_arc', 'self_aura'];
const ELEMENTS: readonly ElementKind[] = ['kinetic', 'cryo', 'pyro', 'toxic', 'voltage', 'void', 'radiant'];
const MODIFIERS: readonly ModifierKind[] = ['fork', 'bounce', 'homing', 'pierce', 'delay', 'gravity_pull', 'trigger', 'conditional'];
const INFUSIONS: readonly InfusionKind[] = ['overcharge', 'efficient', 'long_barrel', 'safeguard', 'volatile'];

/** How many drops a node type is worth. */
const DROP_COUNT: Readonly<Record<NodeKind, number>> = {
  combat: 1,
  elite: 2,
  anomaly: 2,
  workshop: 1,
  rest: 0,
  boss: 3,
};

/**
 * Roll loot for a cleared node.
 *
 * Weighted toward catalysts and essences: the interesting decisions live in
 * *recombination*, so the parts that recombine should be the common drop and
 * foci (which just raise the ceiling) should be rare.
 */
export function rollLoot(rng: Rng, node: NodeKind): LootItem[] {
  const drops: LootItem[] = [];
  for (let i = 0; i < DROP_COUNT[node]; i++) {
    const category = rng.weighted([
      { item: 'catalyst' as const, weight: 34 },
      { item: 'essence' as const, weight: 26 },
      { item: 'infuser' as const, weight: 20 },
      { item: 'shape_glyph' as const, weight: 14 },
      { item: 'focus' as const, weight: 6 },
    ]);

    switch (category) {
      case 'catalyst':
        drops.push({ kind: 'catalyst', modifier: rng.pick(MODIFIERS) });
        break;
      case 'essence':
        drops.push({ kind: 'essence', element: rng.pick(ELEMENTS) });
        break;
      case 'infuser':
        drops.push({ kind: 'infuser', infusion: rng.pick(INFUSIONS) });
        break;
      case 'shape_glyph':
        drops.push({ kind: 'shape_glyph', shape: rng.pick(SHAPES) });
        break;
      case 'focus':
        drops.push({ kind: 'focus', sockets: rng.range(3, 6) });
        break;
    }
  }
  return drops;
}

export function describeLoot(item: LootItem): string {
  switch (item.kind) {
    case 'shape_glyph':
      return `Glyph of ${item.shape}`;
    case 'essence':
      return `${item.element} essence`;
    case 'catalyst':
      return `${item.modifier} catalyst`;
    case 'infuser':
      return `${item.infusion} infuser`;
    case 'focus':
      return `focus (${item.sockets} sockets)`;
  }
}
