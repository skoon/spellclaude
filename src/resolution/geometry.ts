import { chebyshev, directionTowards, DIRECTIONS_8, reflect, type Direction } from '../grid/coords';
import type { ClauseStats } from '../grammar/stats';
import type { Clause } from '../grammar/types';
import {
  add,
  areAllies,
  areEnemies,
  blocksMovement,
  blocksProjectiles,
  conducts,
  hasSight,
  inBounds,
  key,
  tileAt,
  unitAt,
  unitById,
} from '../tactics/board';
import type { Ctx } from '../tactics/context';
import type { Coord } from '../tactics/events';
import { hasStatus } from '../tactics/statuses';
import type { QueuedClause, Unit } from '../tactics/types';

/**
 * Where a clause lands. Geometry decides *which* tiles and units a clause
 * affects; the six steps decide *what* happens to them. No state is changed
 * here except events describing the trajectory.
 */

export interface Hit {
  /** `null` for a strike against an obstacle. */
  readonly unit: number | null;
  readonly at: Coord;
  readonly potency: number;
  /** Where the force arrived from: push direction is measured from here. */
  readonly from: Coord;
  /** Where the attack was launched: half cover is judged from here. `null` for areas, which ignore cover. */
  readonly coverFrom: Coord | null;
  /** Counts as an impact for On Impact triggers. */
  readonly impact: boolean;
  /** Forced displacement regardless of the clause's push (walls shove occupants aside). */
  readonly shove: number;
}

export interface Delivery {
  readonly hits: Hit[];
  /** Tiles the Source touches: they react, and take the Imprint. */
  readonly touched: Coord[];
  /** Where a clause that hit only an obstacle came to rest — its On Impact anchor. */
  readonly obstacleAnchor: Coord | null;
  /** Tiles that receive lingering single-tile zones. */
  readonly lingerTiles: Coord[];
  readonly place: { readonly kind: 'zone' | 'trap' | 'wall'; readonly tiles: Coord[] } | null;
  /** Other traps a chained trap sets off; they join the queue as reactions. */
  readonly setsOff: number[];
}

const dirIndex = (d: Direction): number => DIRECTIONS_8.findIndex((x) => x.dx === d.dx && x.dy === d.dy);
const rotate = (d: Direction, steps: number): Direction => DIRECTIONS_8[(((dirIndex(d) + steps) % 8) + 8) % 8]!;

interface Traveller {
  readonly caster: Unit;
  readonly selective: boolean;
  readonly struck: Set<number>;
}

/** Selective clauses pass through their caster and allies entirely. */
function spared(t: Traveller, unit: Unit): boolean {
  return t.selective && (unit.id === t.caster.id || areAllies(unit, t.caster));
}

interface Trace {
  hits: Hit[];
  end: Coord;
  obstacle: Coord | null;
  lastUnit: Unit | null;
}

/**
 * The tiles a thrown missile passes through on its way to `to`, one step at a
 * time (Bresenham). Not the line-of-sight line, which also counts the tiles
 * either side of an exact diagonal: a bolt flying corner to corner passes
 * between those, it does not visit them.
 */
export function flightPath(from: Coord, to: Coord): Coord[] {
  const out: Coord[] = [];
  let x = from.x;
  let y = from.y;
  const dx = Math.abs(to.x - x);
  const dy = -Math.abs(to.y - y);
  const sx = to.x > x ? 1 : -1;
  const sy = to.y > y ? 1 : -1;
  let error = dx + dy;
  while (x !== to.x || y !== to.y) {
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += sx;
    }
    if (doubled <= dx) {
      error += dx;
      y += sy;
    }
    out.push({ x, y });
  }
  return out;
}

function traceMissile(
  ctx: Ctx,
  t: Traveller,
  q: QueuedClause,
  start: Coord,
  heading: Direction,
  aimed: Coord[] | null,
  reach: number,
  potency: number,
  opts: { pierce: number; bounces: number; home: boolean },
): Trace {
  const board = ctx.state.board;
  const hits: Hit[] = [];
  const traced: Coord[] = [];
  let pos = start;
  let dir = heading;
  let path = aimed;
  let index = 0;
  let pierce = opts.pierce;
  let bounces = opts.bounces;
  let obstacle: Coord | null = null;
  let lastUnit: Unit | null = null;
  const steps = Math.max(reach, path?.length ?? 0);

  for (let step = 0; step < steps; step++) {
    if (opts.home) {
      const prey = nearestUnit(ctx, pos, (u) => areEnemies(u, t.caster) && !t.struck.has(u.id));
      if (prey && !(prey.x === pos.x && prey.y === pos.y)) {
        dir = directionTowards(pos, prey);
        path = null;
      }
    }
    const next = path?.[index] ?? add(pos, dir);

    if (!inBounds(board, next) || blocksProjectiles(board, next)) {
      if (bounces > 0) {
        bounces -= 1;
        path = null;
        dir = reflectOff(ctx, pos, dir);
        ctx.emit({ kind: 'vector.bounced', cause: q.cause, at: pos });
        continue;
      }
      if (inBounds(board, next)) {
        obstacle = next;
        hits.push({ unit: null, at: next, potency, from: pos, coverFrom: null, impact: true, shove: 0 });
      }
      break;
    }

    const from = pos;
    pos = next;
    index += 1;
    traced.push(pos);

    const unit = unitAt(ctx.state, pos);
    if (unit && !t.struck.has(unit.id) && !spared(t, unit)) {
      t.struck.add(unit.id);
      hits.push({ unit: unit.id, at: pos, potency, from, coverFrom: start, impact: true, shove: 0 });
      lastUnit = unit;
      if (pierce > 0) {
        pierce -= 1;
        continue;
      }
      break;
    }
  }

  ctx.emit({ kind: 'path.traced', cause: q.cause, path: q.path, tiles: traced });
  return { hits, end: pos, obstacle, lastUnit };
}

function reflectOff(ctx: Ctx, at: Coord, dir: Direction): Direction {
  const board = ctx.state.board;
  const horizontal = blocksProjectiles(board, { x: at.x + dir.dx, y: at.y });
  const vertical = blocksProjectiles(board, { x: at.x, y: at.y + dir.dy });
  if (horizontal && !vertical) return reflect(dir, 'x');
  if (vertical && !horizontal) return reflect(dir, 'y');
  return reflect(dir, 'both');
}

function nearestUnit(ctx: Ctx, from: Coord, accept: (u: Unit) => boolean): Unit | null {
  let best: Unit | null = null;
  let bestDistance = Infinity;
  for (const unit of ctx.state.units) {
    if (!unit.alive || !accept(unit)) continue;
    const d = chebyshev(from, unit);
    if (d < bestDistance || (d === bestDistance && best && unit.id < best.id)) {
      best = unit;
      bestDistance = d;
    }
  }
  return best;
}

/** Split: three half-strength shards fanning ±45° from where the clause stopped. */
function splinter(ctx: Ctx, t: Traveller, q: QueuedClause, at: Coord, heading: Direction, potency: number, pierce: number): Trace[] {
  ctx.emit({ kind: 'vector.split', cause: q.cause, at });
  return [-1, 0, 1].map((turn) => traceMissile(ctx, t, q, at, rotate(heading, turn), null, 3, Math.floor(potency / 2), { pierce, bounces: 0, home: false }));
}

/** Chain: leap from the last unit struck to the nearest unstruck unit, twice, 75% each time. */
function leap(ctx: Ctx, t: Traveller, q: QueuedClause, from: Unit, potency: number): Hit[] {
  const hits: Hit[] = [];
  let current = from;
  let power = potency;
  for (let link = 0; link < 2; link++) {
    // Water, metal and wet bodies carry the arc further.
    const reach = 3 + (hasStatus(current, 'wet') || conducts(ctx.state.board, current) ? 2 : 0);
    const next = nearestUnit(
      ctx,
      current,
      (u) => !t.struck.has(u.id) && u.id !== t.caster.id && !spared(t, u) && chebyshev(current, u) <= reach && hasSight(ctx.state.board, current, u),
    );
    if (!next) break;
    power = Math.floor(power * 0.75);
    t.struck.add(next.id);
    ctx.emit({ kind: 'chain.leapt', cause: q.cause, from: { x: current.x, y: current.y }, to: { x: next.x, y: next.y }, unit: next.id });
    hits.push({ unit: next.id, at: { x: next.x, y: next.y }, potency: power, from: { x: current.x, y: current.y }, coverFrom: { x: current.x, y: current.y }, impact: true, shove: 0 });
    current = next;
  }
  return hits;
}

function coneTiles(ctx: Ctx, origin: Coord, heading: Direction, depth: number): Coord[] {
  const out: Coord[] = [];
  const norm = Math.hypot(heading.dx, heading.dy);
  for (let dy = -depth; dy <= depth; dy++) {
    for (let dx = -depth; dx <= depth; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) > depth || (dx === 0 && dy === 0)) continue;
      const forward = (dx * heading.dx + dy * heading.dy) / norm;
      const lateral = Math.abs(dx * heading.dy - dy * heading.dx) / norm;
      if (forward <= 0 || lateral >= forward) continue;
      const at = { x: origin.x + dx, y: origin.y + dy };
      if (inBounds(ctx.state.board, at) && !blocksMovement(ctx.state.board, at) && hasSight(ctx.state.board, origin, at)) out.push(at);
    }
  }
  return out;
}

const SOLID_WALLS = new Set(['stone', 'frost', 'life']);

export function isSolidWall(clause: Clause): boolean {
  return clause.form === 'wall' && clause.source !== null && SOLID_WALLS.has(clause.source);
}

export function deliver(ctx: Ctx, q: QueuedClause, clause: Clause, stats: ClauseStats, potency: number): Delivery {
  const caster = unitById(ctx.state, q.caster);
  if (!caster) throw new Error(`Caster ${q.caster} does not exist`);
  const t: Traveller = { caster, selective: stats.selective, struck: new Set() };
  const { origin, target, heading } = q.aim;
  const board = ctx.state.board;
  const has = (b: Clause['behaviors'][number]): boolean => clause.behaviors.includes(b);

  const hits: Hit[] = [];
  const touched: Coord[] = [];
  let obstacleAnchor: Coord | null = null;
  let lastUnit: Unit | null = null;
  let end: Coord = target;
  let place: Delivery['place'] = null;

  switch (clause.form) {
    case 'projectile': {
      const aimed = flightPath(origin, target);
      const trace = traceMissile(ctx, t, q, origin, heading, aimed, stats.reach, potency, {
        pierce: has('pierce') ? 2 : 0,
        bounces: has('bounce') ? 2 : 0,
        home: has('home'),
      });
      hits.push(...trace.hits);
      touched.push(trace.end);
      obstacleAnchor = trace.hits.some((h) => h.unit !== null) ? null : trace.obstacle ? trace.end : null;
      lastUnit = trace.lastUnit;
      end = trace.end;
      break;
    }

    case 'beam': {
      let pos = origin;
      let dir = heading;
      let bounces = has('bounce') ? 2 : 0;
      const traced: Coord[] = [];
      for (let step = 0; step < stats.length; step++) {
        const next = add(pos, dir);
        if (!inBounds(board, next) || blocksProjectiles(board, next)) {
          if (bounces > 0) {
            bounces -= 1;
            dir = reflectOff(ctx, pos, dir);
            ctx.emit({ kind: 'vector.bounced', cause: q.cause, at: pos });
            continue;
          }
          if (inBounds(board, next)) {
            hits.push({ unit: null, at: next, potency, from: pos, coverFrom: null, impact: true, shove: 0 });
            if (traced.length === 0) obstacleAnchor = pos;
          }
          break;
        }
        const from = pos;
        pos = next;
        traced.push(pos);
        touched.push(pos);
        const unit = unitAt(ctx.state, pos);
        if (unit && !t.struck.has(unit.id) && !spared(t, unit)) {
          t.struck.add(unit.id);
          hits.push({ unit: unit.id, at: pos, potency, from, coverFrom: origin, impact: true, shove: 0 });
          lastUnit = unit;
        }
      }
      ctx.emit({ kind: 'path.traced', cause: q.cause, path: q.path, tiles: traced });
      end = pos;
      break;
    }

    case 'cone': {
      for (const at of coneTiles(ctx, origin, heading, stats.length)) {
        touched.push(at);
        const unit = unitAt(ctx.state, at);
        if (unit && !spared(t, unit)) {
          t.struck.add(unit.id);
          hits.push({ unit: unit.id, at, potency, from: origin, coverFrom: origin, impact: true, shove: 0 });
          if (!lastUnit || chebyshev(origin, unit) >= chebyshev(origin, lastUnit)) lastUnit = unit;
        }
      }
      break;
    }

    case 'wave': {
      const perp: Direction = { dx: -heading.dy, dy: heading.dx };
      const blockedLanes = new Set<number>();
      for (let step = 1; step <= stats.length; step++) {
        for (let lane = -stats.radius; lane <= stats.radius; lane++) {
          if (blockedLanes.has(lane)) continue;
          const at = add(add(origin, heading, step), perp, lane);
          if (!inBounds(board, at) || blocksMovement(board, at)) {
            blockedLanes.add(lane);
            continue;
          }
          touched.push(at);
          const unit = unitAt(ctx.state, at);
          if (unit && !t.struck.has(unit.id) && !spared(t, unit)) {
            t.struck.add(unit.id);
            hits.push({ unit: unit.id, at, potency, from: add(at, heading, -1), coverFrom: null, impact: true, shove: 0 });
            lastUnit = unit;
          }
        }
      }
      end = add(origin, heading, stats.length);
      break;
    }

    case 'wall': {
      const perp: Direction = { dx: -heading.dy, dy: heading.dx };
      const tiles: Coord[] = [];
      for (let k = -stats.radius; k <= stats.radius; k++) {
        const at = add(target, perp, k);
        if (!inBounds(board, at) || blocksMovement(board, at) || tileAt(board, at)?.kind !== 'floor') continue;
        tiles.push(at);
        touched.push(at);
        const unit = unitAt(ctx.state, at);
        if (unit && !spared(t, unit)) {
          t.struck.add(unit.id);
          hits.push({ unit: unit.id, at, potency, from: origin, coverFrom: null, impact: true, shove: isSolidWall(clause) ? 1 : 0 });
        }
      }
      place = { kind: 'wall', tiles };
      break;
    }

    case 'zone': {
      const tiles: Coord[] = [];
      for (let dy = -stats.radius; dy <= stats.radius; dy++) {
        for (let dx = -stats.radius; dx <= stats.radius; dx++) {
          const at = { x: target.x + dx, y: target.y + dy };
          if (!inBounds(board, at) || tileAt(board, at)?.kind === 'wall') continue;
          tiles.push(at);
          touched.push(at);
          const unit = unitAt(ctx.state, at);
          if (unit && !spared(t, unit)) {
            t.struck.add(unit.id);
            hits.push({ unit: unit.id, at, potency, from: target, coverFrom: null, impact: true, shove: 0 });
          }
        }
      }
      place = { kind: 'zone', tiles };
      break;
    }

    case 'trap':
      place = { kind: 'trap', tiles: [target] };
      break;

    case 'shield':
    case 'enchantment':
    case 'summon':
    case null:
      throw new Error(`Form '${clause.form}' is not simulated in this build; validation should have sealed it.`);
  }

  // --- behaviors that act after the main trajectory ---
  if (has('chain') && lastUnit) hits.push(...leap(ctx, t, q, lastUnit, potency));
  if (has('split') && clause.form !== 'zone' && clause.form !== 'trap') {
    for (const shard of splinter(ctx, t, q, end, heading, potency, has('pierce') ? 2 : 0)) {
      hits.push(...shard.hits);
      touched.push(shard.end);
    }
  }

  const lingerTiles = has('linger')
    ? dedupe(hits.filter((h) => h.unit !== null).map((h) => h.at).concat(hits.length === 0 ? [end] : []))
    : [];

  ctx.emit({ kind: 'footprint', cause: q.cause, path: q.path, tiles: dedupe(touched) });
  return { hits, touched: dedupe(touched), obstacleAnchor, lingerTiles, place, setsOff: [] };
}

/**
 * A trap being sprung: it strikes whoever set it off (and anything within a
 * Wide trap's radius), splinters if it splits, and names the traps a chained
 * trap sets off.
 */
export function deliverTrapSpring(ctx: Ctx, q: QueuedClause, clause: Clause, stats: ClauseStats, potency: number, at: Coord): Delivery {
  const caster = unitById(ctx.state, q.caster);
  if (!caster) throw new Error(`Caster ${q.caster} does not exist`);
  const t: Traveller = { caster, selective: stats.selective, struck: new Set() };
  const hits: Hit[] = [];
  const touched: Coord[] = [at];

  for (let dy = -stats.radius; dy <= stats.radius; dy++) {
    for (let dx = -stats.radius; dx <= stats.radius; dx++) {
      const unit = unitAt(ctx.state, { x: at.x + dx, y: at.y + dy });
      if (unit && !spared(t, unit)) {
        t.struck.add(unit.id);
        hits.push({ unit: unit.id, at: { x: unit.x, y: unit.y }, potency, from: at, coverFrom: null, impact: true, shove: 0 });
      }
    }
  }
  if (clause.behaviors.includes('split')) {
    for (const shard of splinter(ctx, t, q, at, q.aim.heading, potency, 0)) {
      hits.push(...shard.hits);
      touched.push(shard.end);
    }
  }
  const setsOff = clause.behaviors.includes('chain')
    ? ctx.state.persistents
        .filter((p) => p.kind === 'trap' && p.clause.caster === q.caster && chebyshev(at, p) <= 3)
        .map((p) => p.id)
    : [];
  const lingerTiles = clause.behaviors.includes('linger') ? [at] : [];

  ctx.emit({ kind: 'footprint', cause: q.cause, path: q.path, tiles: dedupe(touched) });
  return { hits, touched: dedupe(touched), obstacleAnchor: hits.length === 0 ? at : null, lingerTiles, place: null, setsOff };
}

export function dedupe(coords: readonly Coord[]): Coord[] {
  const seen = new Set<string>();
  const out: Coord[] = [];
  for (const c of coords) {
    if (seen.has(key(c))) continue;
    seen.add(key(c));
    out.push(c);
  }
  return out;
}

export { rotate };
