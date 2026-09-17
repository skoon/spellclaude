import type { ElementKind } from './elements';
import type { Predicate } from './predicates';
import { describePredicate } from './predicates';
import type { StatusId } from '../status/ids';
import type { SurfaceKind } from '../surfaces/surface';

/**
 * The payload half of the spell language: what actually happens at a point in
 * space. Shapes decide *where*, effects decide *what*. Both are plain data.
 */
export type EffectSpec =
  | { kind: 'damage'; element: ElementKind; power: number }
  | { kind: 'burst'; element: ElementKind; radius: number; power: number; falloff: number }
  | { kind: 'apply_status'; status: StatusId; duration: number; stacks: number; potency: number }
  | { kind: 'create_surface'; surface: SurfaceKind; radius: number; amount: number; duration: number }
  | { kind: 'push'; distance: number }
  | { kind: 'pull'; radius: number; distance: number }
  | { kind: 'heal'; amount: number }
  | { kind: 'vent_heat'; amount: number }
  | { kind: 'consume_status'; status: StatusId; then: EffectSpec }
  | { kind: 'conditional'; predicate: Predicate; then: EffectSpec; otherwise: EffectSpec | null }
  | { kind: 'sequence'; effects: EffectSpec[] };

/** Rough power contribution of an effect, used for cost derivation and AI threat estimation. */
export function effectWeight(effect: EffectSpec): number {
  switch (effect.kind) {
    case 'damage':
      return effect.power;
    case 'burst':
      return effect.power * (1 + effect.radius * 0.6);
    case 'apply_status':
      return 4 * effect.stacks + effect.duration;
    case 'create_surface':
      return 3 + effect.radius * 2;
    case 'push':
      return effect.distance * 2;
    case 'pull':
      return effect.radius * 2 + effect.distance;
    case 'heal':
      return effect.amount * 0.8;
    case 'vent_heat':
      return effect.amount * 0.5;
    case 'consume_status':
      return effectWeight(effect.then) * 0.9;
    case 'conditional':
      // Conditional payloads are discounted: they do not always fire.
      return effectWeight(effect.then) * 0.6 + (effect.otherwise ? effectWeight(effect.otherwise) * 0.4 : 0);
    case 'sequence':
      return effect.effects.reduce((sum, e) => sum + effectWeight(e), 0);
  }
}

export function describeEffect(effect: EffectSpec): string {
  switch (effect.kind) {
    case 'damage':
      return `${effect.power} ${effect.element} damage`;
    case 'burst':
      return `${effect.power} ${effect.element} burst r${effect.radius}`;
    case 'apply_status':
      return `apply ${effect.status} x${effect.stacks} (${effect.duration}r)`;
    case 'create_surface':
      return `create ${effect.surface} r${effect.radius}`;
    case 'push':
      return `push ${effect.distance}`;
    case 'pull':
      return `pull r${effect.radius} by ${effect.distance}`;
    case 'heal':
      return `heal ${effect.amount}`;
    case 'vent_heat':
      return `vent ${effect.amount} heat`;
    case 'consume_status':
      return `consume ${effect.status} -> ${describeEffect(effect.then)}`;
    case 'conditional':
      return `if ${describePredicate(effect.predicate)} -> ${describeEffect(effect.then)}${
        effect.otherwise ? ` else ${describeEffect(effect.otherwise)}` : ''
      }`;
    case 'sequence':
      return effect.effects.map(describeEffect).join(', then ');
  }
}

// --- convenience constructors, so content reads like prose ---

export const damage = (element: ElementKind, power: number): EffectSpec => ({ kind: 'damage', element, power });

export const burst = (element: ElementKind, radius: number, power: number, falloff = 0.25): EffectSpec => ({
  kind: 'burst',
  element,
  radius,
  power,
  falloff,
});

export const applyStatus = (status: StatusId, duration: number, stacks = 1, potency = 1): EffectSpec => ({
  kind: 'apply_status',
  status,
  duration,
  stacks,
  potency,
});

export const createSurface = (surface: SurfaceKind, radius: number, amount = 3, duration = 4): EffectSpec => ({
  kind: 'create_surface',
  surface,
  radius,
  amount,
  duration,
});

export const push = (distance: number): EffectSpec => ({ kind: 'push', distance });

export const pull = (radius: number, distance: number): EffectSpec => ({ kind: 'pull', radius, distance });

export const consumeStatus = (status: StatusId, then: EffectSpec): EffectSpec => ({
  kind: 'consume_status',
  status,
  then,
});

export const conditional = (predicate: Predicate, then: EffectSpec, otherwise: EffectSpec | null = null): EffectSpec => ({
  kind: 'conditional',
  predicate,
  then,
  otherwise,
});

export const sequence = (...effects: EffectSpec[]): EffectSpec => ({ kind: 'sequence', effects });
