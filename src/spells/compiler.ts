import { err, ok, type Result } from '../core/result';
import type { SpellId } from '../core/ids';
import { TUNING } from '../content/tuning';
import type { ElementNode, InfusionNode, ModifierNode, ShapeNode, SpellDefinition } from './nodes';
import { describeInfusion, describeModifier, describeShape } from './nodes';
import { shapeRadius, type CostDelta, type SpellRegistries, type TargetingMode } from './registries';
import { validateDefinition, type CompileError } from './validate';

export interface CostLine {
  readonly source: string;
  readonly mana: number;
  readonly entropy: number;
  readonly power: number;
  readonly note: string;
}

export interface CompiledSpell {
  readonly id: SpellId;
  readonly name: string;
  readonly description: string;
  readonly definition: SpellDefinition;

  readonly shape: ShapeNode;
  readonly element: ElementNode;
  readonly modifiers: readonly ModifierNode[];
  readonly infusions: readonly InfusionNode[];

  readonly manaCost: number;
  readonly apCost: number;
  readonly entropy: number;
  readonly range: number;
  readonly areaOfEffect: number;
  readonly power: number;
  readonly cooldown: number;

  readonly targeting: TargetingMode;
  readonly requiresLineOfSight: boolean;
  readonly friendlyFire: boolean;

  /** Running ledger of how every number above was reached. Drives the Workshop tooltip. */
  readonly costBreakdown: readonly CostLine[];
}

interface Metadata {
  mana: number;
  entropy: number;
  power: number;
  range: number;
  radius: number;
  ap: number;
  cooldown: number;
  friendlyFire: boolean;
}

/**
 * Apply one node's contribution.
 *
 * Flats land before multipliers so that a multiplier always acts on everything
 * accumulated so far — this is what makes node *order* matter and keeps the
 * breakdown readable top to bottom.
 *
 * `escalation` is >1 for a repeated modifier of the same kind: stacking four
 * Forks should not cost four times one Fork, it should cost considerably more.
 */
function applyDelta(meta: Metadata, delta: CostDelta, escalation = 1): void {
  const scaleMult = (mult: number | undefined): number => (mult === undefined ? 1 : 1 + (mult - 1) * escalation);

  meta.mana = (meta.mana + (delta.manaFlat ?? 0) * escalation) * scaleMult(delta.manaMult);
  meta.entropy = (meta.entropy + (delta.entropyFlat ?? 0) * escalation) * scaleMult(delta.entropyMult);
  meta.power = (meta.power + (delta.powerFlat ?? 0) * escalation) * scaleMult(delta.powerMult);
  meta.range += (delta.rangeFlat ?? 0) * escalation;
  meta.radius += (delta.radiusFlat ?? 0) * escalation;
  meta.ap += delta.apFlat ?? 0;
  meta.cooldown += (delta.cooldownFlat ?? 0) * escalation;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * Turn a node graph into the flat numbers the rest of the engine consumes.
 *
 * Nothing downstream ever re-reads the node graph to work out a cost; the
 * compiler is the single place where crafting semantics become simulation
 * parameters.
 */
export function compileSpell(
  definition: SpellDefinition,
  registries: SpellRegistries,
): Result<CompiledSpell, CompileError[]> {
  const structural = validateDefinition(definition, registries);
  if (structural.length > 0) return err(structural);

  const shape = registries.shapes.require(definition.shape.kind);
  const element = registries.elements.require(definition.element.kind);

  const meta: Metadata = {
    mana: shape.baseMana,
    entropy: shape.baseEntropy,
    power: shape.basePower,
    range: shape.baseRange,
    radius: shapeRadius(definition.shape, shape),
    ap: shape.baseAp,
    cooldown: shape.baseCooldown,
    friendlyFire: true,
  };

  const breakdown: CostLine[] = [
    {
      source: shape.name,
      mana: round1(meta.mana),
      entropy: round1(meta.entropy),
      power: round1(meta.power),
      note: describeShape(definition.shape),
    },
  ];

  // --- element ---
  applyDelta(meta, {
    manaMult: element.manaMult,
    entropyMult: element.entropyMult,
    powerMult: element.powerMult * definition.element.potency,
  });
  breakdown.push({
    source: element.name,
    mana: round1(meta.mana),
    entropy: round1(meta.entropy),
    power: round1(meta.power),
    note: `x${element.manaMult} mana, x${element.entropyMult} entropy, potency ${definition.element.potency}`,
  });

  // --- modifiers, in declaration order ---
  const seen = new Map<string, number>();
  for (const node of definition.modifiers) {
    const modifier = registries.modifiers.require(node.kind);
    const repeats = seen.get(node.kind) ?? 0;
    seen.set(node.kind, repeats + 1);
    const escalation = TUNING.modifierEscalation ** repeats;

    applyDelta(meta, modifier.cost(node), escalation);
    breakdown.push({
      source: modifier.name,
      mana: round1(meta.mana),
      entropy: round1(meta.entropy),
      power: round1(meta.power),
      note: repeats > 0 ? `${describeModifier(node)} (repeat x${escalation.toFixed(2)})` : describeModifier(node),
    });
  }

  // --- infusions, always last: they trade the finished spell's axes ---
  for (const node of definition.infusions) {
    const infusion = registries.infusions.require(node.kind);
    applyDelta(meta, infusion.cost(node));
    const flags = infusion.flags?.(node);
    if (flags?.friendlyFire !== undefined) meta.friendlyFire = flags.friendlyFire;
    breakdown.push({
      source: infusion.name,
      mana: round1(meta.mana),
      entropy: round1(meta.entropy),
      power: round1(meta.power),
      note: `${describeInfusion(node)} — ${infusion.description}`,
    });
  }

  const entropy = Math.max(0, round1(meta.entropy));
  if (entropy > TUNING.maxEntropyPerSpell) {
    return err([
      {
        code: 'entropy_ceiling',
        message: `Matrix generates ${entropy} entropy; the hard ceiling is ${TUNING.maxEntropyPerSpell}. It would tear itself apart.`,
      },
    ]);
  }

  return ok({
    id: definition.id,
    name: definition.name,
    description: definition.description,
    definition,
    shape: definition.shape,
    element: definition.element,
    modifiers: definition.modifiers,
    infusions: definition.infusions,

    manaCost: Math.max(1, Math.round(meta.mana)),
    apCost: Math.max(1, Math.round(meta.ap)),
    entropy,
    range: Math.max(0, Math.round(meta.range)),
    areaOfEffect: Math.max(0, Math.round(meta.radius)),
    power: Math.max(1, Math.round(meta.power)),
    cooldown: Math.max(0, Math.round(meta.cooldown)),

    targeting: shape.targeting,
    requiresLineOfSight: shape.requiresLineOfSight,
    friendlyFire: meta.friendlyFire,
    costBreakdown: breakdown,
  });
}

/** One-line summary for logs and the ASCII harness. */
export function summarizeSpell(spell: CompiledSpell): string {
  const parts = [
    describeShape(spell.shape),
    spell.element.kind,
    ...spell.modifiers.map(describeModifier),
    ...spell.infusions.map(describeInfusion),
  ];
  return `${spell.name} [${parts.join(' + ')}] — ${spell.manaCost} mana, ${spell.apCost} AP, ${spell.entropy} entropy, range ${spell.range}, power ${spell.power}`;
}
