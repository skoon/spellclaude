import { TUNING } from '../content/tuning';
import type { EffectSpec } from './effects';
import type { ModifierNode, SpellDefinition } from './nodes';
import type { SpellRegistries } from './registries';

export type CompileErrorCode =
  | 'unknown_shape'
  | 'unknown_element'
  | 'unknown_modifier'
  | 'unknown_infusion'
  | 'incompatible_modifier'
  | 'socket_overflow'
  | 'invalid_parameter'
  | 'effect_too_deep'
  | 'entropy_ceiling';

export interface CompileError {
  readonly code: CompileErrorCode;
  readonly message: string;
  /** Index into `definition.modifiers`, when the error is attributable to one. */
  readonly modifierIndex?: number;
}

const MAX_EFFECT_DEPTH = 5;

function effectDepth(effect: EffectSpec, depth = 1): number {
  switch (effect.kind) {
    case 'consume_status':
      return effectDepth(effect.then, depth + 1);
    case 'conditional':
      return Math.max(
        effectDepth(effect.then, depth + 1),
        effect.otherwise ? effectDepth(effect.otherwise, depth + 1) : depth,
      );
    case 'sequence':
      return effect.effects.reduce((max, e) => Math.max(max, effectDepth(e, depth + 1)), depth);
    default:
      return depth;
  }
}

function validateModifierParameters(node: ModifierNode, index: number): CompileError[] {
  const errors: CompileError[] = [];
  const bad = (message: string) =>
    errors.push({ code: 'invalid_parameter', message, modifierIndex: index });

  switch (node.kind) {
    case 'fork':
      if (node.count < 2) bad('Fork must split into at least 2 vectors.');
      if (node.afterTiles < 0) bad('Fork afterTiles cannot be negative.');
      break;
    case 'bounce':
      if (node.count < 1) bad('Bounce must allow at least 1 reflection.');
      break;
    case 'homing':
      if (node.strength <= 0 || node.strength > 1) bad('Homing strength must be within (0, 1].');
      break;
    case 'pierce':
      if (node.count < 1) bad('Pierce must allow at least 1 body.');
      break;
    case 'delay':
      if (node.rounds < 1) bad('Delay must be at least 1 round.');
      break;
    case 'gravity_pull':
      if (node.radius < 1) bad('Gravity Pull needs a radius of at least 1.');
      if (node.distance < 1) bad('Gravity Pull must move targets at least 1 tile.');
      break;
    case 'trigger':
      if (effectDepth(node.effect) > MAX_EFFECT_DEPTH) {
        errors.push({
          code: 'effect_too_deep',
          message: `Trigger payload nests deeper than ${MAX_EFFECT_DEPTH} levels.`,
          modifierIndex: index,
        });
      }
      break;
    case 'conditional':
      if (effectDepth(node.then) > MAX_EFFECT_DEPTH) {
        errors.push({
          code: 'effect_too_deep',
          message: `Conditional payload nests deeper than ${MAX_EFFECT_DEPTH} levels.`,
          modifierIndex: index,
        });
      }
      break;
  }
  return errors;
}

/**
 * Structural validation, run before any cost arithmetic.
 *
 * Returns *every* problem rather than the first: the Workshop marks all bad
 * sockets at once, which is the difference between a crafting UI that teaches
 * and one that plays whack-a-mole.
 */
export function validateDefinition(definition: SpellDefinition, registries: SpellRegistries): CompileError[] {
  const errors: CompileError[] = [];

  const shape = registries.shapes.get(definition.shape.kind);
  if (!shape) {
    errors.push({ code: 'unknown_shape', message: `Unknown shape '${definition.shape.kind}'.` });
  }
  if (!registries.elements.get(definition.element.kind)) {
    errors.push({ code: 'unknown_element', message: `Unknown element '${definition.element.kind}'.` });
  }

  let socketsUsed = 0;
  definition.modifiers.forEach((node, index) => {
    const modifier = registries.modifiers.get(node.kind);
    if (!modifier) {
      errors.push({ code: 'unknown_modifier', message: `Unknown modifier '${node.kind}'.`, modifierIndex: index });
      return;
    }
    const forbidden = shape?.forbids[node.kind];
    if (forbidden) {
      errors.push({
        code: 'incompatible_modifier',
        message: `${modifier.name} cannot attach to ${shape!.name}. ${forbidden}`,
        modifierIndex: index,
      });
    }
    errors.push(...validateModifierParameters(node, index));
    socketsUsed += modifier.sockets(node);
  });

  if (socketsUsed > definition.sockets) {
    errors.push({
      code: 'socket_overflow',
      message: `Focus has ${definition.sockets} sockets; this matrix needs ${socketsUsed}.`,
    });
  }

  definition.infusions.forEach((node) => {
    if (!registries.infusions.get(node.kind)) {
      errors.push({ code: 'unknown_infusion', message: `Unknown infusion '${node.kind}'.` });
    } else if (node.magnitude <= 0) {
      errors.push({ code: 'invalid_parameter', message: `Infusion '${node.kind}' needs a positive magnitude.` });
    }
  });

  if (definition.shape.kind === 'chain_arc' && definition.shape.chains > TUNING.simulation.maxChainLinks) {
    errors.push({
      code: 'invalid_parameter',
      message: `Chain Arc is capped at ${TUNING.simulation.maxChainLinks} links.`,
    });
  }

  return errors;
}
