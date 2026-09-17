import type { ElementKind } from './elements';
import type { InfusionKind, InfusionNode, ModifierKind, ModifierNode, ShapeKind, ShapeNode } from './nodes';
import type { StatusId } from '../status/ids';
import type { SurfaceKind } from '../surfaces/surface';

export type TargetingMode = 'tile' | 'entity' | 'self';

/** Additive/multiplicative deltas a node contributes to a spell's metadata. */
export interface CostDelta {
  manaFlat?: number;
  manaMult?: number;
  entropyFlat?: number;
  entropyMult?: number;
  apFlat?: number;
  cooldownFlat?: number;
  rangeFlat?: number;
  radiusFlat?: number;
  powerMult?: number;
  powerFlat?: number;
}

export interface ShapeDefinition {
  readonly kind: ShapeKind;
  readonly name: string;
  readonly targeting: TargetingMode;
  readonly requiresLineOfSight: boolean;
  readonly baseMana: number;
  readonly baseAp: number;
  readonly baseEntropy: number;
  readonly basePower: number;
  readonly baseRange: number;
  readonly baseRadius: number;
  readonly baseCooldown: number;
  /** Modifiers this shape structurally cannot accept, with the reason shown in the Workshop. */
  readonly forbids: Partial<Record<ModifierKind, string>>;
}

export interface ElementDefinition {
  readonly kind: ElementKind;
  readonly name: string;
  readonly manaMult: number;
  readonly entropyMult: number;
  readonly powerMult: number;
  /** Status applied on a successful hit. */
  readonly onHit: { status: StatusId; duration: number; stacks: number } | null;
  /** Surface deposited at the point of impact. */
  readonly leaves: { surface: SurfaceKind; radius: number; amount: number; duration: number } | null;
  readonly tags: readonly string[];
}

export interface ModifierDefinition {
  readonly kind: ModifierKind;
  readonly name: string;
  /** Cost is a function of the node's own parameters — `fork x4` must not cost what `fork x2` costs. */
  readonly cost: (node: ModifierNode) => CostDelta;
  /** How many socket slots this consumes. */
  readonly sockets: (node: ModifierNode) => number;
}

export interface InfusionDefinition {
  readonly kind: InfusionKind;
  readonly name: string;
  readonly description: string;
  readonly cost: (node: InfusionNode) => CostDelta;
  /** Non-numeric side effects, e.g. disabling friendly fire. */
  readonly flags?: (node: InfusionNode) => { friendlyFire?: boolean };
}

export class Registry<K extends string, D extends { kind: K }> {
  private readonly entries = new Map<K, D>();

  constructor(definitions: readonly D[] = []) {
    for (const definition of definitions) this.register(definition);
  }

  register(definition: D): void {
    this.entries.set(definition.kind, definition);
  }

  get(kind: K): D | undefined {
    return this.entries.get(kind);
  }

  require(kind: K): D {
    const definition = this.entries.get(kind);
    if (!definition) throw new Error(`No definition registered for '${kind}'`);
    return definition;
  }

  all(): D[] {
    return [...this.entries.values()];
  }
}

export interface SpellRegistries {
  readonly shapes: Registry<ShapeKind, ShapeDefinition>;
  readonly elements: Registry<ElementKind, ElementDefinition>;
  readonly modifiers: Registry<ModifierKind, ModifierDefinition>;
  readonly infusions: Registry<InfusionKind, InfusionDefinition>;
}

/** Radius a shape node declares, falling back to the registry default. */
export function shapeRadius(shape: ShapeNode, definition: ShapeDefinition): number {
  switch (shape.kind) {
    case 'burst':
    case 'lingering_zone':
    case 'self_aura':
      return shape.radius;
    case 'remote_mine':
      return shape.triggerRadius;
    default:
      return definition.baseRadius;
  }
}
