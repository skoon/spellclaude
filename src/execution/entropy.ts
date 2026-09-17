import type { EntityId } from '../core/ids';
import { TUNING } from '../content/tuning';
import type { SimContext } from '../sim/context';
import type { BacklashOutcome } from '../sim/events';

export interface BacklashRoll {
  readonly outcome: BacklashOutcome;
  /** How far over capacity the caster is. Drives both odds and consequences. */
  readonly severity: number;
}

/**
 * Add entropy and decide whether the matrix holds.
 *
 * The economy this creates: mana limits how *much* you cast, entropy limits how
 * *hard* you cast. A build can be cheap and safe, expensive and safe, or cheap
 * and violent — but the third one eventually detonates in your hands, and the
 * player chooses when to accept that.
 */
export function gainEntropy(ctx: SimContext, caster: EntityId, amount: number): BacklashRoll {
  const resources = ctx.world.resources.get(caster);
  if (!resources) return { outcome: 'none', severity: 0 };

  resources.heat += amount;
  ctx.emit({
    kind: 'entropy.gained',
    entity: caster,
    amount,
    heat: Math.round(resources.heat * 10) / 10,
    capacity: resources.heatCapacity,
  });

  const overheat = resources.heat - resources.heatCapacity * TUNING.entropy.safeFraction;
  if (overheat <= 0) return { outcome: 'none', severity: 0 };

  const risk = Math.min(0.95, overheat * TUNING.entropy.riskPerOverheat);
  // A dedicated stream: adding rolls elsewhere must not shift backlash results
  // for an existing seed.
  if (!ctx.rng.fork('backlash').chance(risk)) return { outcome: 'none', severity: overheat };

  const outcome = ctx.rng.weighted<BacklashOutcome>([
    { item: 'fizzle', weight: 30 },
    { item: 'misfire', weight: 28 },
    // The nastier outcomes get likelier the deeper you are into the red.
    { item: 'surge', weight: 14 + overheat * 1.5 },
    { item: 'wild_surge', weight: 6 + overheat },
  ]);
  return { outcome, severity: overheat };
}

/** Shed heat at end of turn. */
export function ventHeat(ctx: SimContext, entity: EntityId): void {
  const resources = ctx.world.resources.get(entity);
  if (!resources || resources.heat <= 0) return;
  const vented = Math.min(resources.heat, resources.heatDecay);
  resources.heat -= vented;
  ctx.emit({
    kind: 'entropy.vented',
    entity,
    amount: vented,
    heat: Math.round(resources.heat * 10) / 10,
  });
}
