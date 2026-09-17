import { DIRECTIONS_8, type Direction } from '../grid/coords';
import { SOURCES } from '../grammar/catalog';
import type { AirKind, GroundKind, SourceId } from '../grammar/types';
import { add, blocksMovement, conducts, inBounds, isFlammable, key, tileAt, unitAt } from './board';
import type { Ctx } from './context';
import { dealDamage } from './damage';
import type { Coord } from './events';
import { applyStatus, hasStatus } from './statuses';
import type { Unit } from './types';

/** Terrain created by an Imprint lasts this long unless its kind says otherwise. */
export const IMPRINT_ROUNDS = 2;

const AIR_KINDS: ReadonlySet<string> = new Set<AirKind>(['smoke', 'steam', 'miasma', 'darkness', 'gust']);

export const isAirKind = (kind: string): kind is AirKind => AIR_KINDS.has(kind);

export function setGround(
  ctx: Ctx,
  at: Coord,
  kind: GroundKind,
  remaining: number | null,
  extra: { source?: SourceId; potency?: number; restores?: GroundKind | null } = {},
): void {
  const tile = tileAt(ctx.state.board, at);
  if (!tile || tile.kind !== 'floor') return;
  tile.ground = { kind, remaining, source: extra.source ?? null, potency: extra.potency ?? 0, restores: extra.restores ?? null };
  ctx.emit({ kind: 'terrain.created', at, layer: 'ground', terrain: kind });
}

export function removeGround(ctx: Ctx, at: Coord): void {
  const tile = tileAt(ctx.state.board, at);
  if (!tile?.ground) return;
  const was = tile.ground.kind;
  tile.ground = null;
  ctx.emit({ kind: 'terrain.removed', at, layer: 'ground', terrain: was });
}

export function setAir(ctx: Ctx, at: Coord, kind: AirKind, remaining: number | null, heading: Direction | null = null): void {
  const tile = tileAt(ctx.state.board, at);
  if (!tile || tile.kind === 'wall') return;
  tile.air = { kind, remaining, heading };
  ctx.emit({ kind: 'terrain.created', at, layer: 'air', terrain: kind });
}

export function removeAir(ctx: Ctx, at: Coord): void {
  const tile = tileAt(ctx.state.board, at);
  if (!tile?.air) return;
  const was = tile.air.kind;
  tile.air = null;
  ctx.emit({ kind: 'terrain.removed', at, layer: 'air', terrain: was });
}

/** Leave a Source's terrain on a tile (the Imprint inflection). */
export function imprint(ctx: Ctx, at: Coord, source: SourceId, heading: Direction): void {
  const kind = SOURCES[source].imprint;
  if (isAirKind(kind)) {
    setAir(ctx, at, kind, IMPRINT_ROUNDS, kind === 'gust' ? heading : null);
    return;
  }
  const tile = tileAt(ctx.state.board, at);
  if (!tile || tile.kind !== 'floor') return;
  // A permanent channel frozen by an imprint thaws back into water, not into bare stone.
  const restores = tile.ground?.remaining === null && tile.ground.kind === 'puddle' && kind === 'ice' ? 'puddle' : null;
  setGround(ctx, at, kind, kind === 'charged' ? 1 : IMPRINT_ROUNDS, { restores });
}

/**
 * What standing on a tile does to a unit — on entering it, when terrain appears
 * beneath it, and at the start of its turn.
 */
export function applyContact(ctx: Ctx, unit: Unit, cause: number | null): void {
  if (!unit.alive) return;
  const tile = tileAt(ctx.state.board, unit);
  if (!tile) return;

  switch (tile.ground?.kind) {
    case 'puddle':
      applyStatus(ctx, unit, 'wet');
      break;
    case 'flames':
      dealDamage(ctx, unit, 3, 'fire', cause, ['flames']);
      applyStatus(ctx, unit, 'burning');
      break;
    case 'charged':
      dealDamage(ctx, unit, 2, 'lightning', cause, ['charged ground']);
      applyStatus(ctx, unit, 'shocked');
      break;
    case 'curtain': {
      const { source, potency } = tile.ground;
      if (source) {
        dealDamage(ctx, unit, potency, source, cause, ['curtain']);
        const bane = SOURCES[source].bane;
        if (bane) applyStatus(ctx, unit, bane);
      }
      break;
    }
    default:
      break;
  }
  if (tile.air?.kind === 'steam') applyStatus(ctx, unit, 'wet');
}

export interface ConductionResult {
  readonly tiles: Coord[];
  readonly units: number[];
}

/**
 * Flood a charge through every connected conductive tile, striking everyone
 * standing in the circuit. This is why a puddle is a tactical object.
 *
 * Units struck are added to `alreadyStruck`: one clause touching several tiles
 * of the same circuit shocks each body in it once, not once per tile.
 */
export function conduct(ctx: Ctx, origin: Coord, cause: number, potency: number, alreadyStruck: Set<number>): ConductionResult {
  const board = ctx.state.board;
  if (!conducts(board, origin)) return { tiles: [], units: [] };

  const seen = new Set<string>([key(origin)]);
  const tiles: Coord[] = [origin];
  const queue: Coord[] = [origin];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const d of DIRECTIONS_8) {
      const next = add(current, d);
      if (!inBounds(board, next) || seen.has(key(next)) || !conducts(board, next)) continue;
      seen.add(key(next));
      tiles.push(next);
      queue.push(next);
    }
  }

  const units: number[] = [];
  const shock = Math.max(1, Math.floor(potency / 2));
  for (const tile of tiles) {
    const unit = unitAt(ctx.state, tile);
    if (!unit || alreadyStruck.has(unit.id)) continue;
    units.push(unit.id);
    alreadyStruck.add(unit.id);
    const wetBonus = hasStatus(unit, 'wet') ? 2 : 0;
    dealDamage(ctx, unit, shock + wetBonus, 'lightning', cause, ['conducted', ...(wetBonus ? ['wet +2'] : [])], shock);
    applyStatus(ctx, unit, 'shocked');
  }
  ctx.emit({ kind: 'conducted', cause, tiles, units });
  return { tiles, units };
}

/**
 * Run a Source into whatever terrain is on a tile (GAME_DESIGN.md §3.2).
 * Returns the name of the reaction, or null if nothing reacted.
 *
 * The caller enforces the Tile-once seal; this function only knows chemistry.
 */
export function reactTile(
  ctx: Ctx,
  at: Coord,
  source: SourceId,
  heading: Direction,
  cause: number,
  potency: number,
  struck: Set<number>,
): string | null {
  const tile = tileAt(ctx.state.board, at);
  if (!tile) return null;
  const ground = tile.ground?.kind ?? null;
  const air = tile.air?.kind ?? null;

  const react = (from: GroundKind | AirKind, to: GroundKind | AirKind | null, reaction: string): string => {
    ctx.emit({ kind: 'terrain.reacted', at, source, from, to, reaction });
    return reaction;
  };

  switch (source) {
    case 'fire':
      if (ground === 'puddle') {
        removeGround(ctx, at);
        setAir(ctx, at, 'steam', 2);
        return react('puddle', 'steam', 'evaporate');
      }
      if (ground === 'ice') {
        setGround(ctx, at, 'puddle', 3);
        return react('ice', 'puddle', 'melt');
      }
      if (ground === 'oil' || ground === 'ink' || ground === 'overgrowth') {
        setGround(ctx, at, 'flames', 3);
        return react(ground, 'flames', 'ignite');
      }
      return null;

    case 'frost':
      if (ground === 'puddle') {
        const permanent = tile.ground!.remaining === null;
        setGround(ctx, at, 'ice', 3, { restores: permanent ? 'puddle' : null });
        const occupant = unitAt(ctx.state, at);
        if (occupant) {
          applyStatus(ctx, occupant, 'wet');
          applyStatus(ctx, occupant, 'chill');
        }
        return react('puddle', 'ice', 'freeze');
      }
      if (ground === 'flames') {
        removeGround(ctx, at);
        setAir(ctx, at, 'smoke', 2);
        return react('flames', 'smoke', 'extinguish');
      }
      if (air === 'steam') {
        removeAir(ctx, at);
        setGround(ctx, at, 'puddle', 3);
        return react('steam', 'puddle', 'condense');
      }
      return null;

    case 'lightning':
      if (ground === 'oil') {
        setGround(ctx, at, 'flames', 3);
        return react('oil', 'flames', 'spark');
      }
      if (conducts(ctx.state.board, at)) {
        conduct(ctx, at, cause, potency, struck);
        return react(ground ?? air ?? 'grate', ground ?? air ?? 'grate', 'conduct');
      }
      return null;

    case 'stone':
      if (ground === 'ice') {
        removeGround(ctx, at);
        const occupant = unitAt(ctx.state, at);
        if (occupant) dealDamage(ctx, occupant, 2, 'stone', cause, ['shattered ice']);
        return react('ice', null, 'shatter');
      }
      return null;

    case 'wind': {
      let reaction: string | null = null;
      if (ground === 'flames') {
        const downwind = add(at, heading);
        if (!blocksMovement(ctx.state.board, downwind) && tileAt(ctx.state.board, downwind)?.kind === 'floor') {
          setGround(ctx, downwind, 'flames', 2);
          reaction = react('flames', 'flames', 'fan');
        }
      }
      if (air && air !== 'gust') {
        const kind = air;
        const remaining = tile.air!.remaining;
        removeAir(ctx, at);
        let landing = at;
        for (let i = 0; i < 2; i++) {
          const next = add(landing, heading);
          if (!inBounds(ctx.state.board, next) || tileAt(ctx.state.board, next)?.kind === 'wall') break;
          landing = next;
        }
        setAir(ctx, landing, kind, remaining);
        reaction = react(kind, kind, 'blow');
      }
      return reaction;
    }

    case 'water':
      if (ground === 'flames') {
        removeGround(ctx, at);
        setAir(ctx, at, 'smoke', 2);
        return react('flames', 'smoke', 'douse');
      }
      if (ground === 'ink') {
        removeGround(ctx, at);
        return react('ink', null, 'dilute');
      }
      return null;

    default:
      return null;
  }
}

/**
 * Omen-step terrain upkeep: flames spread into adjacent flammable ground, gust
 * lanes push, and everything counts down. Deterministic: a player can look at
 * a fire and know exactly where it will be next round.
 */
export function upkeepTerrain(ctx: Ctx): void {
  const board = ctx.state.board;
  const coords: Coord[] = [];
  for (let y = 0; y < board.height; y++) for (let x = 0; x < board.width; x++) coords.push({ x, y });

  // 1. Spread from a snapshot, so fire lit this round does not spread again.
  const burning = coords.filter((c) => tileAt(board, c)?.ground?.kind === 'flames');
  for (const origin of burning) {
    for (const d of DIRECTIONS_8) {
      const next = add(origin, d);
      if (isFlammable(board, next)) {
        const from = tileAt(board, next)!.ground!.kind;
        setGround(ctx, next, 'flames', 3);
        ctx.emit({ kind: 'terrain.reacted', at: next, source: 'fire', from, to: 'flames', reaction: 'spread' });
      }
    }
  }

  // 2. Gusts push units standing in them.
  for (const c of coords) {
    const air = tileAt(board, c)?.air;
    if (air?.kind !== 'gust' || !air.heading) continue;
    const unit = unitAt(ctx.state, c);
    if (!unit) continue;
    const next = add(c, air.heading);
    if (!blocksMovement(board, next) && !unitAt(ctx.state, next) && tileAt(board, next)?.kind === 'floor') {
      ctx.emit({ kind: 'displaced', unit: unit.id, from: { x: unit.x, y: unit.y }, to: next, tiles: 1 });
      unit.x = next.x;
      unit.y = next.y;
      applyContact(ctx, unit, null);
    }
  }

  // 3. Count down.
  for (const c of coords) {
    const tile = tileAt(board, c)!;
    if (tile.ground && tile.ground.remaining !== null) {
      tile.ground.remaining -= 1;
      if (tile.ground.remaining <= 0) {
        const restores = tile.ground.restores;
        removeGround(ctx, c);
        if (restores) setGround(ctx, c, restores, null);
      }
    }
    if (tile.air && tile.air.remaining !== null) {
      tile.air.remaining -= 1;
      if (tile.air.remaining <= 0) removeAir(ctx, c);
    }
    if (tile.structure) {
      tile.structure.remaining -= 1;
      if (tile.structure.remaining <= 0) {
        tile.structure = null;
        ctx.emit({ kind: 'structure.fell', at: c });
      }
    }
  }
}
