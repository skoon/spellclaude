import type { EntityId, SpellId } from '../core/ids';
import { coordEquals, coordKey, type Coord } from '../grid/coords';
import { enemiesOf, healthFraction } from '../entities/queries';
import { TUNING } from '../content/tuning';
import type { SimContext } from '../sim/context';
import { validateCast } from '../execution/validation';
import { movementOptionsWithCost, type MoveOption } from '../combat/actions';
import {
  clamp01,
  coverValue,
  damageValue,
  friendlyFireRisk,
  hazardAvoidance,
  hazardExploitation,
  lethalOpportunity,
  positioning,
  selfPreservation,
} from './considerations';
import { forecastSpell, type SpellForecast } from './estimate';

export type AiDecision =
  | {
      readonly kind: 'cast';
      readonly spell: SpellId;
      readonly target: Coord;
      readonly score: number;
      readonly forecast: SpellForecast;
    }
  | {
      /** Reposition, then cast from the new tile. */
      readonly kind: 'move_cast';
      readonly to: Coord;
      readonly spell: SpellId;
      readonly target: Coord;
      readonly score: number;
      readonly forecast: SpellForecast;
    }
  | { readonly kind: 'move'; readonly to: Coord; readonly score: number }
  | { readonly kind: 'wait'; readonly score: number };

/**
 * Utility AI.
 *
 * Two scoring rules make this behave, and both were arrived at by watching it
 * misbehave without them:
 *
 * 1. **Movement is scored as improvement, not as an absolute.** Scoring a tile
 *    on its own merits means a perfectly ordinary tile scores ~0.5 and the unit
 *    shuffles around forever instead of attacking. A move is worth the
 *    *difference* it makes to position, cover and safety — so a lateral step is
 *    worth nothing, which is correct.
 *
 * 2. **Offence and movement are scored on one shared scale**, with attacks
 *    given the higher ceiling. A unit that can shoot, shoots; a unit that
 *    cannot, repositions to be able to next turn.
 */
export function chooseAction(ctx: SimContext, entity: EntityId): AiDecision {
  const jitter = ctx.rng.fork(`ai:${entity}:${ctx.round}`);
  const candidates: AiDecision[] = [{ kind: 'wait', score: TUNING.ai.actionFloor }];

  candidates.push(...castCandidates(ctx, entity));
  candidates.push(...movementCandidates(ctx, entity));

  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    // Seeded jitter breaks ties without making behaviour unreproducible.
    const score = candidate.score + jitter.next() * 1e-4;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

// --------------------------------------------------------------- offence

function offenceScore(ctx: SimContext, forecast: SpellForecast): number {
  const W = TUNING.ai.offence;
  return clamp01(
    W.damage * damageValue(ctx, forecast.estimatedDamage, forecast.enemiesHit) +
      W.lethal * lethalOpportunity(forecast.likelyKills.length) +
      W.exploit * hazardExploitation(ctx, forecast.enemiesHit) -
      W.friendlyFire * friendlyFireRisk(forecast.estimatedFriendlyDamage),
  );
}

function castCandidates(ctx: SimContext, entity: EntityId): AiDecision[] {
  const known = ctx.world.casters.get(entity)?.knownSpells ?? [];
  if (known.length === 0) return [];

  const targets = targetTiles(ctx, entity);
  const out: AiDecision[] = [];

  for (const spellId of known) {
    for (const target of targets) {
      const validation = validateCast(ctx, entity, spellId, target);
      if (!validation.ok) continue;

      const forecast = forecastSpell(ctx, entity, validation.value.spell, target);
      if (forecast.enemiesHit.length === 0) continue;
      out.push({ kind: 'cast', spell: spellId, target, score: offenceScore(ctx, forecast), forecast });
    }
  }
  return out;
}

/** Enemy tiles plus their surroundings, so area shapes can be aimed off-centre. */
function targetTiles(ctx: SimContext, entity: EntityId): Coord[] {
  const seen = new Set<string>();
  const out: Coord[] = [];
  for (const enemy of enemiesOf(ctx.world, entity)) {
    const position = ctx.world.positionOf(enemy);
    if (!position) continue;
    for (const tile of ctx.grid.topology.disc(position, 1)) {
      if (!ctx.grid.inBounds(tile)) continue;
      const key = coordKey(tile);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(tile);
    }
  }
  return out;
}

// --------------------------------------------------------------- movement

/** Absolute desirability of standing on a tile, 0..1. */
function standingValue(ctx: SimContext, entity: EntityId, at: Coord, preferredRange: number): number {
  const W = TUNING.ai.positional;
  const total = W.positioning + W.cover + W.safety + W.selfPreservation;
  return (
    (W.positioning * positioning(ctx, entity, at, preferredRange) +
      W.cover * coverValue(ctx, entity, at) +
      W.safety * hazardAvoidance(ctx, at) +
      W.selfPreservation * selfPreservation(ctx, entity) * hazardAvoidance(ctx, at)) /
    total
  );
}

function movementCandidates(ctx: SimContext, entity: EntityId): AiDecision[] {
  const options = movementOptionsWithCost(ctx, entity);
  if (options.length === 0) return [];

  const origin = ctx.world.positionOf(entity);
  const resources = ctx.world.resources.get(entity);
  if (!origin || !resources) return [];

  const brain = ctx.world.brains.get(entity);
  const hurt = 1 - healthFraction(ctx.world, entity);
  const preferred = (brain?.preferredRange ?? 3) + Math.round(hurt * 3);
  const here = standingValue(ctx, entity, origin, preferred);

  // Sample evenly rather than truncating, so distant retreats stay reachable
  // even when the reachable set is large.
  const stride = Math.max(1, Math.ceil(options.length / TUNING.ai.maxMoveCandidates));
  const sampled = options.filter((_, index) => index % stride === 0);

  const out: AiDecision[] = [];
  for (const option of sampled) {
    const improvement = standingValue(ctx, entity, option.coord, preferred) - here;
    const score = clamp01(improvement * TUNING.ai.movementGain) * TUNING.ai.movementCeiling;
    out.push({ kind: 'move', to: option.coord, score });

    const shot = bestShotFrom(ctx, entity, option, resources.ap);
    if (shot) out.push(shot);
  }
  return out;
}

/**
 * Best attack available *from a tile the unit has not moved to yet*.
 *
 * Evaluated by standing the unit on the tile, scoring, then putting it back.
 * Nothing is emitted and no other component is touched, so the hypothetical is
 * invisible to the rest of the simulation — but it means an enemy will break
 * cover to take a shot, which is the difference between a threatening AI and
 * one that shuffles.
 */
function bestShotFrom(
  ctx: SimContext,
  entity: EntityId,
  option: MoveOption,
  availableAp: number,
): AiDecision | null {
  const known = ctx.world.casters.get(entity)?.knownSpells ?? [];
  if (known.length === 0) return null;

  const origin = ctx.world.positionOf(entity);
  if (!origin || coordEquals(origin, option.coord)) return null;

  let best: AiDecision | null = null;
  ctx.world.placeAt(entity, option.coord);
  try {
    for (const spellId of known) {
      const spell = ctx.spell(spellId);
      // AP must cover the walk *and* the cast; `validateCast` only knows about
      // the AP the unit has right now, so the move cost is checked here.
      if (!spell || availableAp - option.cost < spell.apCost) continue;

      for (const target of targetTiles(ctx, entity)) {
        const validation = validateCast(ctx, entity, spellId, target);
        if (!validation.ok) continue;

        const forecast = forecastSpell(ctx, entity, validation.value.spell, target);
        if (forecast.enemiesHit.length === 0) continue;

        // Slightly discounted against shooting from where you already stand:
        // committing to a move is riskier than staying put.
        const score = offenceScore(ctx, forecast) * TUNING.ai.moveAndShootDiscount;
        if (!best || score > best.score) {
          best = { kind: 'move_cast', to: option.coord, spell: spellId, target, score, forecast };
        }
      }
    }
  } finally {
    ctx.world.placeAt(entity, origin);
  }
  return best;
}
