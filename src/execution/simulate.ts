import type { EntityId, VectorId } from '../core/ids';
import {
  addCoord,
  chebyshev,
  coordEquals,
  directionTowards,
  lineTiles,
  reflect,
  DIRECTIONS_8,
  type Coord,
  type Direction,
} from '../grid/coords';
import { hasLineOfSight } from '../grid/los';
import { coverBetween } from '../grid/cover';
import { enemiesOf, nearestEntity } from '../entities/queries';
import { TUNING } from '../content/tuning';
import type { SimContext } from '../sim/context';
import type { CompiledSpell } from '../spells/compiler';
import { findModifier } from '../spells/nodes';
import { burst as burstEffect, damage as damageEffect, pull as pullEffect, sequence } from '../spells/effects';
import { surfaceTraits } from '../surfaces/surface';
import { hitTile, isLegalVictim, type HitSource } from './elementalHit';
import { fireConditionals, fireTrigger } from './triggers';
import type { EffectScope } from './effects';
import { resolveEffect } from './effects';
import { schedulePending } from './pending';

interface Traveller {
  readonly id: VectorId;
  readonly parent: VectorId | null;
  readonly depth: number;
  position: Coord;
  direction: Direction;
  /**
   * The aimed line to the target tile, walked before the vector goes ballistic.
   *
   * Without this a projectile travels a heading snapped to one of eight grid
   * directions, which silently disagrees with the straight line the AI forecast
   * and the player's telegraph both draw — so a shot could be shown crossing
   * tiles it never touches. Aim first, then continue on the last heading.
   */
  path: Coord[] | null;
  pathIndex: number;
  /** Tiles of travel left. */
  remaining: number;
  power: number;
  pierceLeft: number;
  bouncesLeft: number;
  /** Tiles of travel before forking; `-1` when the spell never forks. */
  forkAt: number;
  homing: number;
  travelled: number;
  readonly hits: Set<EntityId>;
}

/**
 * Turn a compiled spell into board effects.
 *
 * Shapes decide *where* force lands; `effects`/`elementalHit` decide *what*
 * landing there does. Splitting it this way is what lets a new shape be added
 * without touching damage, statuses or surfaces at all.
 */
export function simulateSpell(
  ctx: SimContext,
  spell: CompiledSpell,
  caster: EntityId,
  targetCoord: Coord,
  targetEntity: EntityId | null,
): void {
  const origin = ctx.world.positionOf(caster);
  if (!origin) return;

  switch (spell.shape.kind) {
    case 'projectile':
      launchTravellers(ctx, spell, caster, origin, targetCoord, false);
      return;
    case 'beam':
      launchTravellers(ctx, spell, caster, origin, targetCoord, true);
      return;
    case 'burst':
      detonateBurst(ctx, spell, caster, targetCoord, targetEntity);
      return;
    case 'self_aura':
      detonateBurst(ctx, spell, caster, origin, null);
      return;
    case 'chain_arc':
      runChain(ctx, spell, caster, targetCoord, targetEntity);
      return;
    case 'remote_mine':
      placeMine(ctx, spell, caster, targetCoord);
      return;
    case 'lingering_zone':
      placeZone(ctx, spell, caster, targetCoord);
      return;
  }
}

// ------------------------------------------------------------ travelling shapes

function launchTravellers(
  ctx: SimContext,
  spell: CompiledSpell,
  caster: EntityId,
  origin: Coord,
  targetCoord: Coord,
  isBeam: boolean,
): void {
  const fork = findModifier(spell.modifiers, 'fork');
  const bounce = findModifier(spell.modifiers, 'bounce');
  const pierce = findModifier(spell.modifiers, 'pierce');
  const homing = findModifier(spell.modifiers, 'homing');

  // `slice(1)` drops the caster's own tile.
  const aimedPath = lineTiles(origin, targetCoord).slice(1);

  const root = spawnTraveller(ctx, spell, {
    parent: null,
    depth: 0,
    position: origin,
    direction: directionTowards(origin, targetCoord),
    path: aimedPath,
    pathIndex: 0,
    // Range is validated in Chebyshev distance — the metric the player sees —
    // but spent one path tile at a time, and a supercover diagonal line holds
    // more tiles than its Chebyshev length. Guaranteeing the aimed path fits
    // keeps a shot the UI called legal from expiring before it arrives.
    remaining: Math.max(spell.range, aimedPath.length),
    power: spell.power,
    // A beam passes through everything in its line by definition.
    pierceLeft: isBeam ? Number.POSITIVE_INFINITY : (pierce?.count ?? 0),
    bouncesLeft: bounce?.count ?? 0,
    forkAt: fork ? fork.afterTiles : -1,
    homing: homing?.strength ?? 0,
  });
  if (!root) return;

  const queue: Traveller[] = [root];
  while (queue.length > 0) {
    const traveller = queue.shift()!;
    stepTraveller(ctx, spell, caster, traveller, queue, fork?.count ?? 0);
  }
}

function spawnTraveller(
  ctx: SimContext,
  spell: CompiledSpell,
  init: Omit<Traveller, 'id' | 'travelled' | 'hits'>,
): Traveller | null {
  if (!ctx.budget.takeVector()) {
    if (ctx.budget.shouldReport('vectors')) {
      ctx.emit({ kind: 'budget.exceeded', what: 'vectors', limit: ctx.budget.limitFor('vectors') });
    }
    return null;
  }
  const traveller: Traveller = { ...init, id: ctx.nextVectorId(), travelled: 0, hits: new Set() };
  ctx.emit({
    kind: 'vector.spawned',
    vector: traveller.id,
    parent: traveller.parent,
    origin: traveller.position,
    direction: traveller.direction,
    element: spell.element.kind,
    power: Math.round(traveller.power),
    depth: traveller.depth,
  });
  return traveller;
}

function stepTraveller(
  ctx: SimContext,
  spell: CompiledSpell,
  caster: EntityId,
  traveller: Traveller,
  queue: Traveller[],
  forkCount: number,
): void {
  const source: HitSource = { caster, friendlyFire: spell.friendlyFire };
  let steps = 0;

  while (traveller.remaining > 0 && steps < TUNING.simulation.maxStepsPerVector) {
    steps++;

    if (traveller.homing > 0) steerHoming(ctx, source, traveller, steps);

    const aimed = traveller.path?.[traveller.pathIndex] ?? null;
    const next = aimed ?? addCoord(traveller.position, traveller.direction);
    const outOfBounds = !ctx.grid.inBounds(next);
    const blocked = outOfBounds || ctx.grid.blocksMove(next);

    if (blocked) {
      if (traveller.bouncesLeft > 0) {
        traveller.direction = reflectOffObstacle(ctx, traveller.position, traveller.direction);
        traveller.bouncesLeft -= 1;
        // Past the point of aim; it continues ballistically from here.
        traveller.path = null;
        ctx.emit({
          kind: 'vector.bounced',
          vector: traveller.id,
          at: traveller.position,
          direction: traveller.direction,
          remaining: traveller.bouncesLeft,
        });
        continue;
      }
      ctx.emit({
        kind: 'vector.blocked',
        vector: traveller.id,
        at: next,
        by: outOfBounds ? 'bounds' : 'wall',
      });
      // Destructible cover eats the shot rather than ignoring it.
      if (!outOfBounds) {
        const destroyed = ctx.grid.damageTerrain(next, Math.round(traveller.power));
        ctx.emit({ kind: 'terrain.damaged', at: next, amount: Math.round(traveller.power) });
        if (destroyed) ctx.emit({ kind: 'terrain.destroyed', at: next, into: destroyed });
      }
      expire(ctx, spell, caster, traveller);
      return;
    }

    const from = traveller.position;
    traveller.position = next;
    traveller.travelled += 1;
    traveller.remaining -= 1;
    if (aimed) {
      traveller.pathIndex += 1;
      // Keep the heading in step with the aimed line, so a bounce off the far
      // wall reflects the direction the vector was actually travelling.
      const dx = Math.sign(next.x - from.x);
      const dy = Math.sign(next.y - from.y);
      if (dx !== 0 || dy !== 0) traveller.direction = { dx, dy };
    }
    ctx.emit({ kind: 'vector.moved', vector: traveller.id, from, to: next });

    if (traveller.forkAt >= 0 && traveller.travelled === traveller.forkAt && forkCount > 0) {
      forkTraveller(ctx, spell, traveller, queue, forkCount);
    }

    const occupant = ctx.world.entityAt(next);
    if (occupant !== null && !traveller.hits.has(occupant) && isLegalVictim(ctx, source, occupant)) {
      traveller.hits.add(occupant);
      const cover = coverBetween(ctx.grid, from, next);
      impact(ctx, spell, caster, traveller, next, occupant, traveller.power * cover.damageMultiplier);

      // Fork-on-impact is the `afterTiles: 0` configuration.
      if (traveller.forkAt === 0 && forkCount > 0) forkTraveller(ctx, spell, traveller, queue, forkCount);

      if (traveller.pierceLeft <= 0) {
        expire(ctx, spell, caster, traveller);
        return;
      }
      traveller.pierceLeft -= 1;
    }
  }

  expire(ctx, spell, caster, traveller);
}

function steerHoming(ctx: SimContext, source: HitSource, traveller: Traveller, step: number): void {
  // A weaker homing glyph corrects less often rather than less accurately —
  // deterministic, and it reads clearly as a wobblier trajectory.
  const cadence = Math.max(1, Math.round(1 / traveller.homing));
  if (step % cadence !== 0) return;

  const candidates = enemiesOf(ctx.world, source.caster).filter(
    (id) => isLegalVictim(ctx, source, id) && !traveller.hits.has(id),
  );
  const prey = nearestEntity(ctx.world, traveller.position, candidates);
  if (prey === null) return;
  const preyPosition = ctx.world.positionOf(prey);
  if (!preyPosition || coordEquals(preyPosition, traveller.position)) return;
  traveller.direction = directionTowards(traveller.position, preyPosition);
  // Seeking overrides the original point of aim.
  traveller.path = null;
}

/** Reflect off whichever axis is actually obstructed. */
function reflectOffObstacle(ctx: SimContext, at: Coord, direction: Direction): Direction {
  const horizontalBlocked = ctx.grid.blocksMove({ x: at.x + direction.dx, y: at.y });
  const verticalBlocked = ctx.grid.blocksMove({ x: at.x, y: at.y + direction.dy });

  if (horizontalBlocked && !verticalBlocked) return reflect(direction, 'x');
  if (verticalBlocked && !horizontalBlocked) return reflect(direction, 'y');
  return reflect(direction, 'both');
}

function forkTraveller(
  ctx: SimContext,
  spell: CompiledSpell,
  parent: Traveller,
  queue: Traveller[],
  count: number,
): void {
  const spawned: VectorId[] = [];
  const baseIndex = DIRECTIONS_8.findIndex(
    (d) => d.dx === parent.direction.dx && d.dy === parent.direction.dy,
  );
  // Fan the children symmetrically around the parent heading.
  const offsets = fanOffsets(count);

  for (const offset of offsets) {
    const direction = DIRECTIONS_8[(((baseIndex + offset) % 8) + 8) % 8]!;
    const child = spawnTraveller(ctx, spell, {
      parent: parent.id,
      depth: parent.depth + 1,
      position: parent.position,
      direction,
      path: null,
      pathIndex: 0,
      remaining: Math.max(1, Math.floor(parent.remaining)),
      power: parent.power,
      pierceLeft: parent.pierceLeft,
      // Children do not fork again; recursive forking is the combinatorial bomb.
      bouncesLeft: parent.bouncesLeft,
      forkAt: -1,
      homing: parent.homing,
    });
    if (!child) break;
    spawned.push(child.id);
    queue.push(child);
  }

  if (spawned.length > 0) {
    ctx.emit({ kind: 'vector.forked', vector: parent.id, into: spawned, at: parent.position });
  }
  // The parent is consumed by the split.
  parent.remaining = 0;
}

function fanOffsets(count: number): number[] {
  const offsets: number[] = [];
  for (let i = 0; i < count; i++) {
    const half = Math.ceil(i / 2);
    offsets.push(i % 2 === 0 ? half : -half);
  }
  return offsets;
}

function impact(
  ctx: SimContext,
  spell: CompiledSpell,
  caster: EntityId,
  traveller: Traveller | null,
  at: Coord,
  victim: EntityId | null,
  power: number,
): void {
  ctx.emit({ kind: 'impact', vector: traveller?.id ?? null, at, target: victim });
  hitTile(ctx, { caster, friendlyFire: spell.friendlyFire }, at, spell.element.kind, power, { tags: ['impact'] });

  const scope: EffectScope = { caster, spell, at, target: victim };
  fireConditionals(ctx, scope);
  fireTrigger(ctx, 'on_hit', scope);
  if (victim !== null && !ctx.world.isAlive(victim)) fireTrigger(ctx, 'on_kill', scope);
}

function expire(ctx: SimContext, spell: CompiledSpell, caster: EntityId, traveller: Traveller): void {
  ctx.emit({ kind: 'vector.expired', vector: traveller.id, at: traveller.position });
  fireTrigger(ctx, 'on_expire', {
    caster,
    spell,
    at: traveller.position,
    target: ctx.world.entityAt(traveller.position),
  });
}

// ---------------------------------------------------------------- area shapes

function detonateBurst(
  ctx: SimContext,
  spell: CompiledSpell,
  caster: EntityId,
  at: Coord,
  targetEntity: EntityId | null,
): void {
  ctx.emit({ kind: 'impact', vector: null, at, target: targetEntity });
  resolveEffect(ctx, burstEffect(spell.element.kind, spell.areaOfEffect, spell.power), {
    caster,
    spell,
    at,
    target: targetEntity,
  });

  const scope: EffectScope = { caster, spell, at, target: targetEntity };
  fireConditionals(ctx, scope);
  fireTrigger(ctx, 'on_hit', scope);
  if (targetEntity !== null && !ctx.world.isAlive(targetEntity)) fireTrigger(ctx, 'on_kill', scope);
  fireTrigger(ctx, 'on_expire', scope);
}

// ----------------------------------------------------------------- chain arcs

/**
 * Chain lightning.
 *
 * Links jump further when the current holder is standing on a conductive
 * surface. That is a property of the *world*, not of any one spell — water is
 * always a better conductor than air, whatever is being cast through it.
 */
function runChain(
  ctx: SimContext,
  spell: CompiledSpell,
  caster: EntityId,
  targetCoord: Coord,
  targetEntity: EntityId | null,
): void {
  const source: HitSource = { caster, friendlyFire: spell.friendlyFire };
  const shape = spell.shape.kind === 'chain_arc' ? spell.shape : null;
  if (!shape) return;

  let current = targetEntity ?? ctx.world.entityAt(targetCoord);
  if (current === null || !isLegalVictim(ctx, source, current)) return;

  const struck = new Set<EntityId>();
  let power = spell.power;
  let from = ctx.world.positionOf(caster) ?? targetCoord;

  for (let link = 0; link < shape.chains; link++) {
    if (current === null) break;
    const position = ctx.world.positionOf(current);
    if (!position) break;
    if (link > 0 && !ctx.budget.takeChainLink()) {
      if (ctx.budget.shouldReport('chain_links')) {
        ctx.emit({ kind: 'budget.exceeded', what: 'chain_links', limit: ctx.budget.limitFor('chain_links') });
      }
      break;
    }

    struck.add(current);
    if (link > 0) ctx.emit({ kind: 'chain.jumped', from, to: position, index: link, target: current });
    impact(ctx, spell, caster, null, position, current, power);

    from = position;
    power *= 0.85;

    const surface = ctx.grid.surfaceAt(position);
    const conductiveBonus = surface && surfaceTraits(surface.kind).conductive ? 2 : 0;
    const reach = shape.chainRange + conductiveBonus;

    current = nextChainTarget(ctx, source, position, reach, struck);
  }
}

function nextChainTarget(
  ctx: SimContext,
  source: HitSource,
  from: Coord,
  reach: number,
  struck: ReadonlySet<EntityId>,
): EntityId | null {
  const candidates = ctx.world.livingEntities().filter((id) => {
    // The caster is the origin of the arc, not a link in it. Allies still are
    // links when friendly fire is on — that hazard is intentional.
    if (id === source.caster) return false;
    if (struck.has(id) || !isLegalVictim(ctx, source, id)) return false;
    const position = ctx.world.positionOf(id);
    if (!position || chebyshev(from, position) > reach) return false;
    return hasLineOfSight(ctx.grid, from, position).visible;
  });
  return nearestEntity(ctx.world, from, candidates);
}

// ------------------------------------------------------- deferred placements

/**
 * A mine's own payload is single-tile: the element applied where it sits.
 * Area damage is the job of an `on_expire` trigger, which keeps "what does the
 * shape do" and "what did the player bolt onto it" from double-counting.
 */
function placeMine(ctx: SimContext, spell: CompiledSpell, caster: EntityId, at: Coord): void {
  if (spell.shape.kind !== 'remote_mine') return;
  const gravity = findModifier(spell.modifiers, 'gravity_pull');
  const delay = findModifier(spell.modifiers, 'delay');
  const armDelay = spell.shape.armDelay + (delay?.rounds ?? 0);

  const payload = gravity
    ? sequence(pullEffect(gravity.radius, gravity.distance), damageEffect(spell.element.kind, spell.power))
    : damageEffect(spell.element.kind, spell.power);

  schedulePending(ctx, {
    kind: 'mine',
    at,
    fireOnRound: ctx.round + Math.max(1, armDelay),
    remaining: 1,
    triggerRadius: spell.shape.triggerRadius,
    effect: payload,
    source: caster,
    spell: spell.id,
    label: `${spell.name} (mine)`,
  });
}

function placeZone(ctx: SimContext, spell: CompiledSpell, caster: EntityId, at: Coord): void {
  if (spell.shape.kind !== 'lingering_zone') return;
  const delay = findModifier(spell.modifiers, 'delay');

  schedulePending(ctx, {
    kind: 'zone',
    at,
    fireOnRound: ctx.round + (delay?.rounds ?? 0),
    remaining: spell.shape.duration,
    triggerRadius: spell.areaOfEffect,
    effect: burstEffect(spell.element.kind, spell.areaOfEffect, spell.power, 0),
    source: caster,
    spell: spell.id,
    label: `${spell.name} (zone)`,
  });
}
