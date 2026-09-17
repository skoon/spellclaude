import type { EntityId } from '../core/ids';
import { TUNING } from '../content/tuning';
import { coordKey, type Coord } from '../grid/coords';
import type { SimContext } from '../sim/context';
import type { ElementKind } from '../spells/elements';
import { applyStatus } from '../status/apply';
import { makeSurface, surfaceTraits, type SurfaceKind } from '../surfaces/surface';
import { surfaceReaction } from '../surfaces/reactions';
import { dealDamage } from './damage';
import { applySurfaceContact } from './movement';

/**
 * Surface simulation.
 *
 * Lives in `execution/` rather than `surfaces/` on purpose: `surfaces/` is the
 * pure data layer (what a surface *is*, how it reacts), and this is the system
 * that mutates the world using it. Keeping the two apart means the reaction
 * table stays readable by designers and testable without a World.
 */

export function createSurfaceAt(
  ctx: SimContext,
  at: Coord,
  kind: SurfaceKind,
  amount: number,
  duration: number,
): void {
  if (!ctx.grid.inBounds(at) || ctx.grid.blocksMove(at)) return;
  ctx.grid.setSurface(at, makeSurface(kind, amount, duration));
  ctx.emit({ kind: 'surface.created', at, surface: kind, amount });

  const occupant = ctx.world.entityAt(at);
  if (occupant !== null) applySurfaceContact(ctx, occupant, at);
}

export function removeSurfaceAt(ctx: SimContext, at: Coord): void {
  const surface = ctx.grid.surfaceAt(at);
  if (!surface) return;
  ctx.grid.setSurface(at, null);
  ctx.emit({ kind: 'surface.removed', at, surface: surface.kind });
}

export interface SurfaceImpact {
  /** Multiplier the reaction applies to damage delivered to this tile's occupant. */
  readonly damageMultiplier: number;
}

const NO_IMPACT: SurfaceImpact = { damageMultiplier: 1 };

/**
 * Run an element into whatever surface is on a tile.
 *
 * Called once per impacted tile before damage is applied, so a reaction's
 * multiplier (oil igniting, water conducting) lands on the same hit that caused
 * it rather than a turn later.
 */
export function applyElementToSurface(
  ctx: SimContext,
  at: Coord,
  element: ElementKind,
  source: EntityId | null,
): SurfaceImpact {
  const surface = ctx.grid.surfaceAt(at);
  if (!surface) return NO_IMPACT;

  const reaction = surfaceReaction(surface.kind, element);
  if (!reaction) return NO_IMPACT;

  const previous = surface.kind;
  if (reaction.becomes === null) {
    removeSurfaceAt(ctx, at);
  } else if (reaction.becomes !== previous) {
    ctx.grid.setSurface(at, makeSurface(reaction.becomes, reaction.amount ?? surface.amount, reaction.duration ?? surface.duration));
  } else {
    if (reaction.amount !== undefined) surface.amount = reaction.amount;
    if (reaction.duration !== undefined) surface.duration = reaction.duration;
  }
  ctx.emit({ kind: 'surface.reacted', at, from: previous, to: reaction.becomes, element });

  const occupant = ctx.world.entityAt(at);
  if (occupant !== null) {
    if (reaction.statusOnOccupant) {
      const { status, duration, stacks } = reaction.statusOnOccupant;
      applyStatus(ctx, occupant, status, duration, { stacks, source });
    }
    if (reaction.detonationPower) {
      dealDamage(ctx, source, occupant, reaction.detonationPower, element, ['detonation', reaction.name]);
    }
  } else if (reaction.detonationPower) {
    // Detonations still hurt adjacent bodies even with nobody on the tile itself.
    for (const neighbor of ctx.grid.topology.ring(at, 1)) {
      const bystander = ctx.world.entityAt(neighbor);
      if (bystander !== null) {
        dealDamage(ctx, source, bystander, Math.round(reaction.detonationPower / 2), element, ['detonation', 'splash']);
      }
    }
  }

  if (reaction.conducts) conduct(ctx, at, element, source);
  return { damageMultiplier: reaction.damageMultiplier ?? 1 };
}

/**
 * Flood a charge through every orthogonally connected conductive tile.
 *
 * This is the reason a puddle is a tactical object rather than decoration: one
 * Voltage hit anywhere in the pool reaches everyone standing in it.
 */
export function conduct(ctx: SimContext, origin: Coord, element: ElementKind, source: EntityId | null): void {
  const originSurface = ctx.grid.surfaceAt(origin);
  if (!originSurface || !surfaceTraits(originSurface.kind).conductive) return;

  const visited = new Set<string>([coordKey(origin)]);
  const region: Coord[] = [origin];
  const queue: Coord[] = [origin];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const neighbor of ctx.grid.topology.neighbors(current)) {
      const key = coordKey(neighbor);
      if (visited.has(key)) continue;
      const surface = ctx.grid.surfaceAt(neighbor);
      if (!surface || !surfaceTraits(surface.kind).conductive) continue;
      visited.add(key);
      region.push(neighbor);
      queue.push(neighbor);
    }
  }

  const affected: EntityId[] = [];
  for (const tile of region) {
    const occupant = ctx.world.entityAt(tile);
    if (occupant === null) continue;
    affected.push(occupant);
    applyStatus(ctx, occupant, 'wet', 2, { source });
  }
  ctx.emit({ kind: 'conduction', origin, tiles: region, affected });
}

/**
 * Round-start surface upkeep: burn, spread, decay.
 *
 * Deliberately deterministic — no spread rolls. A player must be able to look
 * at a fire and know exactly which tiles it reaches next turn, or the
 * environment stops being a tool and becomes a hazard you avoid entirely.
 */
export function propagateSurfaces(ctx: SimContext): void {
  const { grid } = ctx;

  // 1. Contact and tick damage for whoever is standing in something.
  //    Contact is re-applied every round, not just on entry: a unit that began
  //    the encounter in a puddle is just as wet as one that walked into it.
  for (const node of grid.all()) {
    const surface = node.surface;
    if (!surface) continue;
    const occupant = ctx.world.entityAt(node.coord);
    if (occupant === null) continue;

    applySurfaceContact(ctx, occupant, node.coord);

    const traits = surfaceTraits(surface.kind);
    if (traits.tickDamage <= 0) continue;
    if (!ctx.world.isAlive(occupant)) continue;
    ctx.emit({ kind: 'surface.tick', at: node.coord, surface: surface.kind, entity: occupant, damage: traits.tickDamage });
    dealDamage(ctx, null, occupant, traits.tickDamage, elementForSurface(surface.kind), ['surface', surface.kind]);
  }

  // 2. Fire spreads. Snapshot first so fire lit this round does not spread again
  //    in the same round — otherwise one spark crosses the whole board instantly.
  const fireTiles = grid.all().filter((node) => node.surface?.kind === 'fire').map((node) => node.coord);
  for (const origin of fireTiles) {
    for (const neighbor of grid.topology.disc(origin, TUNING.surfaces.fireSpreadRadius)) {
      if (!grid.inBounds(neighbor) || coordKey(neighbor) === coordKey(origin)) continue;
      if (grid.surfaceAt(neighbor)?.kind === 'fire') continue;
      if (!grid.isFlammable(neighbor)) continue;
      createSurfaceAt(ctx, neighbor, 'fire', TUNING.surfaces.fireSpreadAmount, 3);
      ctx.emit({ kind: 'surface.spread', from: origin, to: neighbor, surface: 'fire' });
      const destroyed = grid.damageTerrain(neighbor, 4);
      if (destroyed) ctx.emit({ kind: 'terrain.destroyed', at: neighbor, into: destroyed });
    }
  }

  // 3. Decay.
  for (const node of grid.all()) {
    const surface = node.surface;
    if (!surface) continue;
    const traits = surfaceTraits(surface.kind);
    surface.amount -= surface.kind === 'fire' ? TUNING.surfaces.fireBurnRate : traits.decayPerRound;
    if (surface.duration !== Number.POSITIVE_INFINITY) surface.duration -= 1;
    if (surface.amount <= 0 || surface.duration <= 0) removeSurfaceAt(ctx, node.coord);
  }
}

function elementForSurface(kind: SurfaceKind): ElementKind {
  switch (kind) {
    case 'fire':
      return 'pyro';
    case 'toxic_cloud':
      return 'toxic';
    case 'void_rift':
      return 'void';
    case 'steam':
      return 'pyro';
    default:
      return 'kinetic';
  }
}
