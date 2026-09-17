import { chebyshev, directionTowards, type Direction } from '../grid/coords';
import { FORMS, LIMITS, SOURCES } from '../grammar/catalog';
import { clauseStats, type ClauseStats } from '../grammar/stats';
import type { Clause, ClausePath, Condition, LinkedClause, StatusId } from '../grammar/types';
import { linkAt, pathKey } from '../grammar/types';
import {
  add,
  areAllies,
  blocksMovement,
  elevationAt,
  halfCoverBetween,
  inBounds,
  key,
  tileAt,
  unitAt,
  unitById,
} from '../tactics/board';
import type { Ctx } from '../tactics/context';
import { dealDamage, settleDeaths } from '../tactics/damage';
import type { Coord } from '../tactics/events';
import { applyStatus, hasStatus, removeStatus } from '../tactics/statuses';
import { applyContact, imprint, reactTile, removeAir, removeGround, setGround } from '../tactics/terrain';
import type { BattleState, CauseRecord, Persistent, QueuedClause, Unit } from '../tactics/types';
import { deliver, deliverTrapSpring, isSolidWall, type Delivery, type Hit } from './geometry';

/**
 * The resolver (GAME_DESIGN.md §2.9).
 *
 * Every clause runs the same six steps against all its targets at once —
 * Strike, Afflict, Move, Shape, Settle, Echo. Anything a clause provokes waits
 * in a first-in-first-out queue rather than interrupting it, and five seals
 * guarantee the queue always empties.
 */

type DeliveryFn = (ctx: Ctx, q: QueuedClause, clause: Clause, stats: ClauseStats, potency: number) => Delivery;

interface QueueItem {
  readonly q: QueuedClause;
  /** Replaces normal geometry — used when a trap springs or a zone ticks. */
  readonly delivery?: DeliveryFn;
}

/** The queue currently draining for a battle. Reactions raised mid-resolution join it. */
const activeQueues = new WeakMap<BattleState, QueueItem[]>();

export function causeRecord(state: BattleState, cause: number): CauseRecord {
  return (state.causes[cause] ??= { echoed: [], reacted: [], entries: 0 });
}

/** The clause at a queued entry's path, with any Paradox Wild swap applied. */
export function effectiveClause(q: QueuedClause): Clause {
  const base = q.path.length === 0 ? q.incantation.primary : linkAt(q.incantation, q.path)?.clause;
  if (!base) throw new Error(`No clause at path ${pathKey(q.path)}`);
  return q.sourceOverride ? { ...base, source: q.sourceOverride } : base;
}

function childLinks(q: QueuedClause): readonly LinkedClause[] {
  return q.path.length === 0 ? q.incantation.links : (linkAt(q.incantation, q.path)?.links ?? []);
}

/** Add a clause to the queue, draining it now if nothing else is resolving. */
export function resolve(ctx: Ctx, item: QueueItem, reason = 'cast'): void {
  const anchor = item.q.aim.origin;
  ctx.emit({ kind: 'queue.enqueued', cause: item.q.cause, path: item.q.path, generation: item.q.generation, anchor, reason });

  const active = activeQueues.get(ctx.state);
  if (active) {
    active.push(item);
    return;
  }
  const queue: QueueItem[] = [item];
  activeQueues.set(ctx.state, queue);
  try {
    while (queue.length > 0) resolveEntry(ctx, queue.shift()!);
  } finally {
    activeQueues.delete(ctx.state);
  }
}

// ------------------------------------------------------------------ snapshots

/** The target as it was the instant a trigger happened — what conditions read. */
interface Snapshot {
  readonly unit: number;
  readonly x: number;
  readonly y: number;
  readonly team: Unit['team'];
  readonly kind: Unit['kind'];
  readonly anchored: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly statuses: readonly StatusId[];
  readonly terrain: readonly string[];
  readonly elevation: number;
}

function snapshot(ctx: Ctx, unit: Unit): Snapshot {
  const tile = tileAt(ctx.state.board, unit);
  return {
    unit: unit.id,
    x: unit.x,
    y: unit.y,
    team: unit.team,
    kind: unit.kind,
    anchored: unit.anchored,
    hp: unit.hp,
    maxHp: unit.maxHp,
    statuses: Object.keys(unit.statuses) as StatusId[],
    terrain: [tile?.ground?.kind, tile?.air?.kind].filter((k): k is NonNullable<typeof k> => k !== undefined),
    elevation: tile?.elevation ?? 0,
  };
}

export function evaluateCondition(ctx: Ctx, condition: Condition, target: Snapshot | null, anchor: Coord, caster: Unit, casterFlux: number): boolean {
  switch (condition.kind) {
    case 'target_status':
      return target !== null && target.statuses.includes(condition.status);
    case 'target_terrain':
      return target !== null && target.terrain.includes(condition.terrain);
    case 'anchor_terrain': {
      const tile = tileAt(ctx.state.board, anchor);
      return tile?.ground?.kind === condition.terrain || tile?.air?.kind === condition.terrain;
    }
    case 'target_is':
      if (target === null) return false;
      switch (condition.relation) {
        case 'enemy':
          return target.team !== caster.team && target.team !== 'neutral';
        case 'ally':
          return target.team === caster.team && target.unit !== caster.id;
        case 'construct':
          return target.kind === 'construct';
        case 'anchored':
          return target.anchored;
        case 'higher_ground':
          return target.elevation > elevationAt(ctx.state.board, caster);
      }
      return false;
    case 'target_below_half':
      return target !== null && target.hp * 2 < target.maxHp;
    case 'caster_overflowing':
      return casterFlux >= 7;
  }
}

// ----------------------------------------------------------------- the entry

function resolveEntry(ctx: Ctx, item: QueueItem): void {
  const { q } = item;
  const record = causeRecord(ctx.state, q.cause);

  if (record.entries >= LIMITS.queueCeiling) {
    ctx.emit({ kind: 'queue.sealed', cause: q.cause, path: q.path, seal: 'queue_ceiling', detail: `more than ${LIMITS.queueCeiling} clauses for one cause` });
    return;
  }
  record.entries += 1;

  const caster = unitById(ctx.state, q.caster);
  if (!caster) return;
  const clause = effectiveClause(q);
  if (!clause.form || !clause.source) throw new Error(`Incomplete clause at ${pathKey(q.path)} reached the resolver`);

  ctx.emit({ kind: 'clause.resolving', cause: q.cause, path: q.path, generation: q.generation });
  const consumed = consume(ctx, q);
  if (consumed === 'gone') return;

  const stats = clauseStats(clause, { consumed: consumed === 'consumed' });
  const potency = q.surge ? Math.floor(stats.potency * 1.5) : stats.potency;
  ctx.emit({ kind: 'clause.begun', cause: q.cause, path: q.path, generation: q.generation, source: clause.source, form: clause.form });

  const delivery = (item.delivery ?? deliver)(ctx, q, clause, stats, potency);
  const snapshots = new Map<number, Snapshot>();
  for (const hit of delivery.hits) {
    if (hit.unit === null || snapshots.has(hit.unit)) continue;
    const unit = unitById(ctx.state, hit.unit);
    if (unit) snapshots.set(hit.unit, snapshot(ctx, unit));
  }
  const casterFlux = caster.flux;

  step(ctx, q, 'strike');
  strike(ctx, q, clause, delivery);
  step(ctx, q, 'afflict');
  afflict(ctx, clause, delivery, snapshots);
  step(ctx, q, 'move');
  move(ctx, q, stats, delivery);
  step(ctx, q, 'shape');
  shape(ctx, q, clause, stats, potency, delivery);
  step(ctx, q, 'settle');
  const deaths = settleDeaths(ctx, q.cause);
  step(ctx, q, 'echo');
  echo(ctx, item, delivery, snapshots, deaths, caster, casterFlux);

  ctx.emit({ kind: 'clause.completed', cause: q.cause, path: q.path });
}

const step = (ctx: Ctx, q: QueuedClause, name: 'strike' | 'afflict' | 'move' | 'shape' | 'settle' | 'echo'): void => {
  ctx.emit({ kind: 'step', cause: q.cause, path: q.path, step: name });
};

/** Spend a Consuming condition's status or terrain. */
function consume(ctx: Ctx, q: QueuedClause): 'none' | 'consumed' | 'gone' {
  if (!q.consume) return 'none';
  const { unit: unitId, status, tile, terrain } = q.consume;

  if (status && unitId !== null) {
    const unit = unitById(ctx.state, unitId);
    if (unit?.alive && removeStatus(ctx, unit, status, 'consumed')) return 'consumed';
  }
  if (terrain && tile) {
    const t = tileAt(ctx.state.board, tile);
    if (t?.ground?.kind === terrain) {
      removeGround(ctx, tile);
      return 'consumed';
    }
    if (t?.air?.kind === terrain) {
      removeAir(ctx, tile);
      return 'consumed';
    }
  }
  ctx.emit({ kind: 'queue.skipped', cause: q.cause, path: q.path, reason: 'consumed_elsewhere', detail: `${status ?? terrain} was already gone` });
  return 'gone';
}

// ------------------------------------------------------------ 1 · strike

function strike(ctx: Ctx, q: QueuedClause, clause: Clause, delivery: Delivery): void {
  const source = clause.source!;
  for (const hit of delivery.hits) {
    if (hit.unit === null) {
      strikeObstacle(ctx, hit);
      continue;
    }
    const unit = unitById(ctx.state, hit.unit);
    if (!unit?.alive || hit.potency <= 0) continue;

    let amount = hit.potency;
    const notes: string[] = [];
    if (source === 'lightning' && hasStatus(unit, 'wet')) {
      amount += 2;
      notes.push('wet +2');
    }
    if (hasStatus(unit, 'exposed')) {
      amount += 2;
      notes.push('exposed +2');
    }
    if (source === 'fire' && hasStatus(unit, 'wet')) {
      amount = Math.floor(amount / 2);
      notes.push('wet halves fire');
    }
    if (source === 'stone' && hasStatus(unit, 'frozen')) {
      amount *= 2;
      notes.push('shatter ×2');
    }
    if (unit.resist.includes(source)) {
      amount = Math.floor(amount / 2);
      notes.push('resisted');
    }
    if (hit.coverFrom && halfCoverBetween(ctx.state.board, hit.coverFrom, unit)) {
      amount -= 2;
      notes.push('half cover −2');
    }
    if (unit.facing && arrivesFromFront(unit, hit.coverFrom ?? hit.from)) {
      amount = Math.floor(amount / 2);
      notes.push('warded front ½');
    }
    dealDamage(ctx, unit, Math.max(0, amount), source, q.cause, notes, hit.potency);
  }
}

/** A warded unit's shield covers the half-plane it faces. Blows from the side or behind get through. */
export function arrivesFromFront(unit: Unit, source: Coord): boolean {
  if (!unit.facing) return false;
  const dx = source.x - unit.x;
  const dy = source.y - unit.y;
  if (dx === 0 && dy === 0) return false;
  return dx * unit.facing.dx + dy * unit.facing.dy > 0;
}

function strikeObstacle(ctx: Ctx, hit: Hit): void {
  const tile = tileAt(ctx.state.board, hit.at);
  if (!tile || hit.potency <= 0) return;
  if (tile.structure) {
    tile.structure.integrity -= hit.potency;
    const destroyed = tile.structure.integrity <= 0;
    ctx.emit({ kind: 'object.damaged', at: hit.at, amount: hit.potency, destroyed });
    if (destroyed) {
      tile.structure = null;
      ctx.emit({ kind: 'structure.fell', at: hit.at });
    }
    return;
  }
  if (tile.integrity === null) return;
  tile.integrity -= hit.potency;
  const destroyed = tile.integrity <= 0;
  ctx.emit({ kind: 'object.damaged', at: hit.at, amount: hit.potency, destroyed });
  if (destroyed) {
    tile.kind = 'floor';
    tile.integrity = null;
    setGround(ctx, hit.at, 'rubble', null);
  }
}

// ----------------------------------------------------------- 2 · afflict

function afflict(ctx: Ctx, clause: Clause, delivery: Delivery, snapshots: ReadonlyMap<number, Snapshot>): void {
  const source = SOURCES[clause.source!];
  const seen = new Set<number>();
  for (const hit of delivery.hits) {
    if (hit.unit === null || seen.has(hit.unit)) continue;
    seen.add(hit.unit);
    const unit = unitById(ctx.state, hit.unit);
    if (!unit?.alive || unit.hp <= 0) continue;

    // Stone breaks what was frozen when it struck; the Strike already doubled the damage.
    if (source.id === 'stone' && snapshots.get(unit.id)?.statuses.includes('frozen')) {
      removeStatus(ctx, unit, 'frozen', 'consumed');
    }
    if (source.bane) applyStatus(ctx, unit, source.bane);

    // Wind fans flames from a burning body into everyone beside it.
    if (source.id === 'wind' && hasStatus(unit, 'burning')) {
      for (const other of ctx.state.units) {
        if (other.alive && other.id !== unit.id && chebyshev(other, unit) === 1) applyStatus(ctx, other, 'burning');
      }
    }
  }
}

// -------------------------------------------------------------- 3 · move

function move(ctx: Ctx, q: QueuedClause, stats: ClauseStats, delivery: Delivery): void {
  const pushes = new Map<number, { dir: Direction; distance: number; forced: boolean }>();
  for (const hit of delivery.hits) {
    if (hit.unit === null || pushes.has(hit.unit)) continue;
    const forced = hit.shove > 0;
    const distance = forced ? hit.shove : stats.push;
    if (distance <= 0) continue;
    const unit = unitById(ctx.state, hit.unit);
    if (!unit?.alive) continue;
    const dir = hit.from.x === unit.x && hit.from.y === unit.y ? q.aim.heading : directionTowards(hit.from, unit);
    pushes.set(hit.unit, { dir, distance, forced });
  }

  // Farthest from the origin moves first, so a packed line moves together;
  // units only collide with things the same clause isn't also moving.
  const order = [...pushes.keys()].sort((a, b) => {
    const ua = unitById(ctx.state, a)!;
    const ub = unitById(ctx.state, b)!;
    return chebyshev(q.aim.origin, ub) - chebyshev(q.aim.origin, ua) || a - b;
  });
  for (const id of order) {
    const { dir, distance, forced } = pushes.get(id)!;
    pushUnit(ctx, unitById(ctx.state, id)!, dir, distance, q.cause, forced);
  }
}

const COLLISION_PER_TILE = 2;
const CHASM_CLING_DAMAGE = 8;
const FALL_PER_LEVEL = 2;

/**
 * Displacement, tile by tile (GAME_DESIGN.md §3.5). Distance is added up
 * (push, Staggered), then doubled (Lifted), then adjusted (Anchored).
 *
 * A `forced` nudge — a wall rising under someone — is a fixed step aside, not a
 * blow: it neither spends nor benefits from Staggered or Lifted.
 */
export function pushUnit(ctx: Ctx, unit: Unit, dir: Direction, base: number, cause: number | null, forced = false): number {
  const staggered = !forced && hasStatus(unit, 'staggered');
  let distance = base + (staggered ? 1 : 0);
  if (staggered) removeStatus(ctx, unit, 'staggered', 'displaced');
  if (!forced && hasStatus(unit, 'lifted')) distance *= 2;
  if (unit.anchored) distance = Math.max(0, distance - 1);
  if (distance <= 0) return 0;

  const board = ctx.state.board;
  const start = { x: unit.x, y: unit.y };
  let travelled = 0;
  let iceBonus = 0;

  for (let i = 0; i < distance; i++) {
    const next = add(unit, dir);
    const remaining = distance - i;
    const collision = COLLISION_PER_TILE * remaining * (staggered ? 2 : 1);

    if (!inBounds(board, next) || blocksMovement(board, next)) {
      dealDamage(ctx, unit, collision, null, cause, ['collision']);
      ctx.emit({ kind: 'collided', unit: unit.id, into: 'obstacle', damage: collision });
      break;
    }
    const other = unitAt(ctx.state, next);
    if (other) {
      dealDamage(ctx, unit, collision, null, cause, ['collision']);
      dealDamage(ctx, other, collision, null, cause, ['collision']);
      ctx.emit({ kind: 'collided', unit: unit.id, into: other.id, damage: collision });
      break;
    }
    if (tileAt(board, next)!.kind === 'chasm') {
      if (unit.anchored || unit.kind === 'apostate') {
        dealDamage(ctx, unit, CHASM_CLING_DAMAGE, null, cause, ['clung to the edge']);
        ctx.emit({ kind: 'fell', unit: unit.id, levels: 0, into: 'chasm' });
      } else {
        unit.x = next.x;
        unit.y = next.y;
        travelled += 1;
        unit.hp = 0;
        ctx.emit({ kind: 'fell', unit: unit.id, levels: 0, into: 'chasm' });
      }
      break;
    }

    const drop = elevationAt(board, unit) - elevationAt(board, next);
    unit.x = next.x;
    unit.y = next.y;
    travelled += 1;
    if (drop > 0) {
      dealDamage(ctx, unit, FALL_PER_LEVEL * drop, null, cause, ['fall']);
      ctx.emit({ kind: 'fell', unit: unit.id, levels: drop, into: 'ledge' });
    }
    enterTile(ctx, unit, cause);
    if (tileAt(board, unit)?.ground?.kind === 'ice' && iceBonus < 3) {
      distance += 1;
      iceBonus += 1;
    }
  }

  if (travelled > 0) ctx.emit({ kind: 'displaced', unit: unit.id, from: start, to: { x: unit.x, y: unit.y }, tiles: travelled });
  return travelled;
}

/** Everything that happens when a unit arrives on a tile, however it got there. */
export function enterTile(ctx: Ctx, unit: Unit, cause: number | null): void {
  applyContact(ctx, unit, cause);
  const trap = ctx.state.persistents.find((p): p is Extract<Persistent, { kind: 'trap' }> => {
    if (p.kind !== 'trap') return false;
    const clause = effectiveClause(p.clause);
    if (chebyshev(p, unit) > clauseStats(clause).radius) return false;
    // A Selective snare doesn't even notice its own side walking over it.
    const caster = unitById(ctx.state, p.clause.caster);
    const friendly = caster !== null && (unit.id === caster.id || areAllies(unit, caster));
    return !(clause.inflections.includes('selective') && friendly);
  });
  if (trap) springTrap(ctx, trap);
}

export function springTrap(ctx: Ctx, trap: Extract<Persistent, { kind: 'trap' }>): void {
  const index = ctx.state.persistents.indexOf(trap);
  if (index < 0) return;
  // Retire before resolving: a trap must never be able to spring itself twice.
  ctx.state.persistents.splice(index, 1);
  const at = { x: trap.x, y: trap.y };
  ctx.emit({ kind: 'persistent.triggered', id: trap.id, persistent: 'trap', at });
  const q: QueuedClause = { ...trap.clause, aim: { ...trap.clause.aim, target: at } };
  resolve(ctx, { q, delivery: (c, qq, clause, stats, potency) => deliverTrapSpring(c, qq, clause, stats, potency, at) }, 'trap sprung');
}

// ------------------------------------------------------------- 4 · shape

function shape(ctx: Ctx, q: QueuedClause, clause: Clause, stats: ClauseStats, potency: number, delivery: Delivery): void {
  const source = clause.source!;
  const record = causeRecord(ctx.state, q.cause);
  const struck = new Set(delivery.hits.flatMap((h) => (h.unit === null ? [] : [h.unit])));
  const board = ctx.state.board;

  const before = new Map(delivery.touched.map((c) => [key(c), terrainSignature(ctx, c)]));

  for (const at of delivery.touched) {
    const tile = tileAt(board, at);
    if (!tile) continue;
    if (record.reacted.includes(key(at))) {
      if (tile.ground || tile.air) {
        ctx.emit({ kind: 'queue.sealed', cause: q.cause, path: q.path, seal: 'tile_once', detail: `${key(at)} already reacted to this cause` });
      }
      continue;
    }
    if (reactTile(ctx, at, source, q.aim.heading, q.cause, potency, struck)) record.reacted.push(key(at));
  }

  if (stats.imprint) for (const at of delivery.touched) imprint(ctx, at, source, q.aim.heading);

  if (delivery.place) placePersistent(ctx, q, clause, stats, potency, delivery);

  for (const at of delivery.lingerTiles) {
    ctx.state.persistents.push({
      id: ctx.state.nextPersistentId++,
      kind: 'zone',
      clause: { ...q, consume: null },
      tiles: [at],
      remaining: 2,
      struck: [],
      lingering: true,
      potency: stats.gentle ? 0 : Math.max(1, Math.floor(potency / 2)),
    });
    ctx.emit({ kind: 'persistent.created', id: ctx.state.nextPersistentId - 1, persistent: 'zone', at, cause: q.cause });
  }

  // Terrain that appeared under someone touches them now, not next turn.
  for (const at of delivery.touched) {
    if (terrainSignature(ctx, at) === before.get(key(at))) continue;
    const unit = unitAt(ctx.state, at);
    if (unit) applyContact(ctx, unit, q.cause);
  }
}

const terrainSignature = (ctx: Ctx, at: Coord): string => {
  const tile = tileAt(ctx.state.board, at);
  return `${tile?.ground?.kind ?? ''}|${tile?.air?.kind ?? ''}|${tile?.structure ? 's' : ''}`;
};

function placePersistent(ctx: Ctx, q: QueuedClause, clause: Clause, stats: ClauseStats, potency: number, delivery: Delivery): void {
  const place = delivery.place!;
  const base = { ...q, consume: null };
  switch (place.kind) {
    case 'zone': {
      const id = ctx.state.nextPersistentId++;
      ctx.state.persistents.push({
        id,
        kind: 'zone',
        clause: base,
        tiles: place.tiles,
        remaining: stats.duration,
        struck: delivery.hits.flatMap((h) => (h.unit === null ? [] : [h.unit])),
        lingering: false,
        potency,
      });
      ctx.emit({ kind: 'persistent.created', id, persistent: 'zone', at: q.aim.target, cause: q.cause });
      return;
    }
    case 'trap': {
      const id = ctx.state.nextPersistentId++;
      const at = place.tiles[0]!;
      ctx.state.persistents.push({ id, kind: 'trap', clause: base, x: at.x, y: at.y, remaining: stats.duration });
      ctx.emit({ kind: 'persistent.created', id, persistent: 'trap', at, cause: q.cause });
      return;
    }
    case 'wall':
      for (const at of place.tiles) {
        const tile = tileAt(ctx.state.board, at);
        if (!tile || unitAt(ctx.state, at)) continue;
        if (isSolidWall(clause)) {
          tile.structure = { source: clause.source!, remaining: stats.duration, integrity: 10 };
          ctx.emit({ kind: 'structure.raised', at, source: clause.source! });
        } else {
          setGround(ctx, at, 'curtain', stats.duration, { source: clause.source!, potency });
        }
      }
      return;
  }
}

// -------------------------------------------------------------- 6 · echo

function echo(
  ctx: Ctx,
  item: QueueItem,
  delivery: Delivery,
  snapshots: ReadonlyMap<number, Snapshot>,
  deaths: { unit: Unit; x: number; y: number }[],
  caster: Unit,
  casterFlux: number,
): void {
  const { q } = item;

  // Reactions of other objects: chained traps join the queue behind this spell's own echoes.
  const reactions = delivery.setsOff
    .map((id) => ctx.state.persistents.find((p) => p.id === id))
    .filter((p): p is Extract<Persistent, { kind: 'trap' }> => p?.kind === 'trap');

  // A trap that has only just been hidden hasn't happened yet: its echoes wait until it is sprung.
  const links = delivery.place?.kind === 'trap' ? [] : childLinks(q);
  if (links.length > 0 && q.generation >= LIMITS.generationLimit) {
    links.forEach((_, index) => {
      ctx.emit({ kind: 'queue.sealed', cause: q.cause, path: [...q.path, index], seal: 'generation_limit', detail: `generation ${q.generation} cannot echo` });
    });
  } else {
    const record = causeRecord(ctx.state, q.cause);
    const impacts = uniqueImpacts(delivery);
    const struck = new Set(delivery.hits.flatMap((h) => (h.unit === null ? [] : [h.unit])));

    links.forEach((link, index) => {
      const path = [...q.path, index];
      const targets: { unit: number | null; at: Coord }[] = [];

      switch (link.trigger) {
        case 'on_impact':
          targets.push(...impacts);
          if (targets.length === 0 && delivery.obstacleAnchor) targets.push({ unit: null, at: delivery.obstacleAnchor });
          break;
        case 'on_death':
          for (const death of deaths) if (struck.has(death.unit.id)) targets.push({ unit: death.unit.id, at: { x: death.x, y: death.y } });
          break;
        case 'after_delay':
          schedule(ctx, q, link, path);
          return;
        default:
          throw new Error(`Trigger '${link.trigger}' is not simulated in this build; validation should have sealed it.`);
      }

      for (const target of targets) {
        const echoKey = `${pathKey(path)}|${target.unit ?? key(target.at)}`;
        if (record.echoed.includes(echoKey)) {
          ctx.emit({ kind: 'queue.sealed', cause: q.cause, path, seal: 'one_echo_per_target', detail: echoKey });
          continue;
        }
        const snap = target.unit === null ? null : (snapshots.get(target.unit) ?? null);
        if (link.condition && !evaluateCondition(ctx, link.condition, snap, target.at, caster, casterFlux)) {
          ctx.emit({ kind: 'queue.skipped', cause: q.cause, path, reason: 'condition_not_met', detail: `target ${target.unit ?? key(target.at)}` });
          continue;
        }
        record.echoed.push(echoKey);
        resolve(ctx, { q: childClause(q, link, path, target.at, target.unit) }, link.trigger ?? 'echo');
      }
    });
  }

  for (const trap of reactions) springTrap(ctx, trap);
}

function uniqueImpacts(delivery: Delivery): { unit: number; at: Coord }[] {
  const seen = new Set<number>();
  const out: { unit: number; at: Coord }[] = [];
  for (const hit of delivery.hits) {
    if (hit.unit === null || !hit.impact || seen.has(hit.unit)) continue;
    seen.add(hit.unit);
    out.push({ unit: hit.unit, at: hit.at });
  }
  return out;
}

/** Build the queued clause a trigger produces, anchored where the trigger happened. */
export function childClause(parent: QueuedClause, link: LinkedClause, path: ClausePath, at: Coord, unit: number | null): QueuedClause {
  const clause = link.clause;
  const stats = clauseStats(clause);
  const placed = clause.form ? FORMS[clause.form].origin === 'placed' : false;
  const heading = parent.aim.heading;
  const target = placed ? at : add(at, heading, Math.max(1, stats.reach));

  const condition = link.condition;
  const consume =
    condition && 'consume' in condition && condition.consume
      ? condition.kind === 'target_status'
        ? { unit, status: condition.status, tile: null, terrain: null }
        : { unit, status: null, tile: at, terrain: condition.terrain }
      : null;

  return {
    cause: parent.cause,
    generation: parent.generation + 1,
    caster: parent.caster,
    incantation: parent.incantation,
    path,
    aim: { origin: at, target, heading },
    anchorUnit: unit,
    consume,
    surge: false,
    sourceOverride: null,
  };
}

function schedule(ctx: Ctx, parent: QueuedClause, link: LinkedClause, path: ClausePath): void {
  const record = causeRecord(ctx.state, parent.cause);
  const echoKey = `${pathKey(path)}|delay|${key(parent.aim.target)}`;
  if (record.echoed.includes(echoKey)) {
    ctx.emit({ kind: 'queue.sealed', cause: parent.cause, path, seal: 'one_echo_per_target', detail: echoKey });
    return;
  }
  record.echoed.push(echoKey);
  const at = parent.aim.target;
  const id = ctx.state.nextPersistentId++;
  const clause = childClause(parent, { ...link, condition: null }, path, at, null);
  ctx.state.persistents.push({ id, kind: 'delayed', clause, fireRound: ctx.state.round + (link.delay ?? 1), condition: link.condition });
  ctx.emit({ kind: 'persistent.created', id, persistent: 'delayed', at, cause: parent.cause });
}

// ------------------------------------------------------ persistent upkeep

/** Omen step: fire delayed clauses that are due, in creation order. */
export function fireDelayed(ctx: Ctx): void {
  const due = ctx.state.persistents.filter(
    (p): p is Extract<Persistent, { kind: 'delayed' }> => p.kind === 'delayed' && p.fireRound <= ctx.state.round,
  );
  for (const delayed of due) {
    ctx.state.persistents.splice(ctx.state.persistents.indexOf(delayed), 1);
    const at = delayed.clause.aim.origin;
    ctx.emit({ kind: 'persistent.triggered', id: delayed.id, persistent: 'delayed', at });

    const caster = unitById(ctx.state, delayed.clause.caster);
    if (!caster) continue;
    let q = delayed.clause;
    if (delayed.condition) {
      const occupant = unitAt(ctx.state, at);
      const snap = occupant ? snapshot(ctx, occupant) : null;
      if (!evaluateCondition(ctx, delayed.condition, snap, at, caster, caster.flux)) {
        ctx.emit({ kind: 'queue.skipped', cause: q.cause, path: q.path, reason: 'condition_not_met', detail: 'at the moment of firing' });
        continue;
      }
      const c = delayed.condition;
      if ('consume' in c && c.consume) {
        q = {
          ...q,
          anchorUnit: occupant?.id ?? null,
          consume:
            c.kind === 'target_status'
              ? { unit: occupant?.id ?? null, status: c.status, tile: null, terrain: null }
              : { unit: occupant?.id ?? null, status: null, tile: at, terrain: c.terrain },
        };
      }
    }
    resolve(ctx, { q }, 'delay elapsed');
  }
}

/** Omen step: zones strike everyone inside. Only a unit's first strike from a zone counts as an impact. */
export function tickZones(ctx: Ctx, only?: ReadonlySet<number>): void {
  const zones = ctx.state.persistents.filter(
    (p): p is Extract<Persistent, { kind: 'zone' }> => p.kind === 'zone' && (only === undefined || only.has(p.id)),
  );
  for (const zone of zones) {
    const struckBefore = new Set(zone.struck);
    const hits: Hit[] = [];
    for (const at of zone.tiles) {
      const unit = unitAt(ctx.state, at);
      if (!unit) continue;
      const clause = effectiveClause(zone.clause);
      const caster = unitById(ctx.state, zone.clause.caster);
      if (caster && clause.inflections.includes('selective') && (unit.id === caster.id || areAllies(unit, caster))) continue;
      hits.push({ unit: unit.id, at, potency: zone.potency, from: zone.tiles[Math.floor(zone.tiles.length / 2)]!, coverFrom: null, impact: !zone.lingering && !struckBefore.has(unit.id), shove: 0 });
      if (!zone.struck.includes(unit.id)) zone.struck.push(unit.id);
    }

    if (hits.length > 0) {
      ctx.emit({ kind: 'persistent.triggered', id: zone.id, persistent: 'zone', at: zone.tiles[0]! });
      resolve(
        ctx,
        {
          q: zone.clause,
          delivery: () => ({ hits, touched: [], obstacleAnchor: null, lingerTiles: [], place: null, setsOff: [] }),
        },
        zone.lingering ? 'lingering zone' : 'zone tick',
      );
    }

    zone.remaining -= 1;
    if (zone.remaining <= 0) {
      ctx.state.persistents.splice(ctx.state.persistents.indexOf(zone), 1);
      ctx.emit({ kind: 'persistent.expired', id: zone.id });
    }
  }
}

/** Round end: traps count down and fizzle. */
export function expireTraps(ctx: Ctx): void {
  for (const trap of ctx.state.persistents.filter((p): p is Extract<Persistent, { kind: 'trap' }> => p.kind === 'trap')) {
    trap.remaining -= 1;
    if (trap.remaining <= 0) {
      ctx.state.persistents.splice(ctx.state.persistents.indexOf(trap), 1);
      ctx.emit({ kind: 'persistent.expired', id: trap.id });
    }
  }
}

