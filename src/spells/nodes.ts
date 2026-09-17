import type { SpellId } from '../core/ids';
import type { ElementKind } from './elements';
import type { EffectSpec } from './effects';
import { describeEffect } from './effects';
import type { Predicate } from './predicates';
import { describePredicate } from './predicates';

// ---------------------------------------------------------------- shape node

export type ShapeKind =
  | 'projectile'
  | 'beam'
  | 'burst'
  | 'remote_mine'
  | 'lingering_zone'
  | 'chain_arc'
  | 'self_aura';

export type ShapeNode =
  | { kind: 'projectile' }
  | { kind: 'beam' }
  | { kind: 'burst'; radius: number }
  | { kind: 'remote_mine'; armDelay: number; triggerRadius: number }
  | { kind: 'lingering_zone'; radius: number; duration: number }
  | { kind: 'chain_arc'; chains: number; chainRange: number }
  | { kind: 'self_aura'; radius: number };

// -------------------------------------------------------------- element node

export interface ElementNode {
  kind: ElementKind;
  /** Multiplies the shape's base power. 1.0 is the unmodified glyph. */
  potency: number;
}

// ------------------------------------------------------------- modifier node

export type TriggerKind = 'on_hit' | 'on_kill' | 'on_expire' | 'on_move' | 'on_tile_enter';

export type ModifierKind =
  | 'fork'
  | 'bounce'
  | 'homing'
  | 'pierce'
  | 'delay'
  | 'gravity_pull'
  | 'trigger'
  | 'conditional';

export type ModifierNode =
  /** Split into `count` vectors after travelling `afterTiles`, or on impact when that is 0. */
  | { kind: 'fork'; count: number; afterTiles: number }
  /** Reflect off walls up to `count` times instead of expiring. */
  | { kind: 'bounce'; count: number }
  /** Curve toward the nearest valid target each step; 0..1. */
  | { kind: 'homing'; strength: number }
  /** Pass through up to `count` bodies. */
  | { kind: 'pierce'; count: number }
  /** Hold the payload for `rounds` before it resolves. */
  | { kind: 'delay'; rounds: number }
  /** Drag everything within `radius` inward by `distance` tiles. */
  | { kind: 'gravity_pull'; radius: number; distance: number }
  /** Run `effect` when `on` fires. */
  | { kind: 'trigger'; on: TriggerKind; effect: EffectSpec }
  /** Branch on a predicate evaluated at the point of impact. */
  | { kind: 'conditional'; predicate: Predicate; then: EffectSpec; otherwise: EffectSpec | null };

// ------------------------------------------------------------- infusion node

export type InfusionKind = 'overcharge' | 'efficient' | 'long_barrel' | 'safeguard' | 'volatile';

export interface InfusionNode {
  kind: InfusionKind;
  /** Scales the trade-off. 1 is a single rank. */
  magnitude: number;
}

// --------------------------------------------------------- spell definition

export interface SpellDefinition {
  readonly id: SpellId;
  readonly name: string;
  readonly description: string;
  readonly shape: ShapeNode;
  readonly element: ElementNode;
  /** Order matters: modifiers apply left to right during simulation. */
  readonly modifiers: readonly ModifierNode[];
  readonly infusions: readonly InfusionNode[];
  /** Socket budget of the focus this spell is bound to. */
  readonly sockets: number;
}

export function describeShape(shape: ShapeNode): string {
  switch (shape.kind) {
    case 'projectile':
      return 'projectile';
    case 'beam':
      return 'beam';
    case 'burst':
      return `burst r${shape.radius}`;
    case 'remote_mine':
      return `remote mine (arms in ${shape.armDelay}, trigger r${shape.triggerRadius})`;
    case 'lingering_zone':
      return `lingering zone r${shape.radius} for ${shape.duration}r`;
    case 'chain_arc':
      return `chain arc x${shape.chains} (range ${shape.chainRange})`;
    case 'self_aura':
      return `self aura r${shape.radius}`;
  }
}

export function describeModifier(modifier: ModifierNode): string {
  switch (modifier.kind) {
    case 'fork':
      return `fork x${modifier.count}${modifier.afterTiles > 0 ? ` after ${modifier.afterTiles} tiles` : ' on impact'}`;
    case 'bounce':
      return `bounce x${modifier.count}`;
    case 'homing':
      return `homing ${Math.round(modifier.strength * 100)}%`;
    case 'pierce':
      return `pierce x${modifier.count}`;
    case 'delay':
      return `delay ${modifier.rounds}r`;
    case 'gravity_pull':
      return `gravity pull r${modifier.radius} by ${modifier.distance}`;
    case 'trigger':
      return `${modifier.on}: ${describeEffect(modifier.effect)}`;
    case 'conditional':
      return `if ${describePredicate(modifier.predicate)} -> ${describeEffect(modifier.then)}`;
  }
}

export function describeInfusion(infusion: InfusionNode): string {
  return `${infusion.kind} x${infusion.magnitude}`;
}

/** Modifiers whose trigger fires at `on`, in declaration order. */
export function triggersFor(
  modifiers: readonly ModifierNode[],
  on: TriggerKind,
): Extract<ModifierNode, { kind: 'trigger' }>[] {
  return modifiers.filter(
    (m): m is Extract<ModifierNode, { kind: 'trigger' }> => m.kind === 'trigger' && m.on === on,
  );
}

export function findModifier<K extends ModifierKind>(
  modifiers: readonly ModifierNode[],
  kind: K,
): Extract<ModifierNode, { kind: K }> | undefined {
  return modifiers.find((m): m is Extract<ModifierNode, { kind: K }> => m.kind === kind);
}
