import type { BattleState, Coord, TacticsEvent } from '@engine/api';
import { STATUS_NAMES } from '@engine/api';
import type { SceneUnit } from './scene';

/**
 * Animation from the event stream (GAME_DESIGN.md §5.2). One action's events
 * become a timeline of beats, in resolution order, so what you watch is what
 * the log says. Pure: the same events always make the same timeline.
 */

export type Beat =
  | { readonly kind: 'cast'; readonly start: number; readonly duration: number; readonly at: Coord; readonly source: string | null }
  | { readonly kind: 'travel'; readonly start: number; readonly duration: number; readonly from: Coord; readonly to: Coord; readonly source: string | null }
  | { readonly kind: 'impact'; readonly start: number; readonly duration: number; readonly tiles: readonly Coord[]; readonly source: string | null }
  | { readonly kind: 'popup'; readonly start: number; readonly duration: number; readonly at: Coord; readonly text: string; readonly tone: 'damage' | 'heal' | 'status'; readonly unit: number; readonly amount: number }
  | { readonly kind: 'pulse'; readonly start: number; readonly duration: number; readonly at: Coord }
  | { readonly kind: 'move'; readonly start: number; readonly duration: number; readonly unit: number; readonly from: Coord; readonly to: Coord }
  | { readonly kind: 'death'; readonly start: number; readonly duration: number; readonly unit: number; readonly at: Coord };

export interface Timeline {
  readonly beats: readonly Beat[];
  readonly duration: number;
  /** False under reduced motion: nothing moves, and the marks hold still for a moment. */
  readonly motion: boolean;
}

/** Milliseconds. Short: a turn should read at a glance, not play like a cutscene. */
export const PACE = { cast: 140, perTile: 45, minTravel: 120, impact: 170, popup: 650, pulse: 320, perStep: 110, death: 360, beat: 70, still: 1400 } as const;

// A beat before it is placed on the clock; distributes over the union, which plain Omit does not.
type Unstarted = Beat extends infer B ? (B extends Beat ? Omit<B, 'start'> : never) : never;

const distance = (a: Coord, b: Coord): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export function buildTimeline(events: readonly TacticsEvent[], before: BattleState, options: { reducedMotion: boolean }): Timeline {
  const motion = !options.reducedMotion;
  const beats: Beat[] = [];
  const at = new Map(before.units.map((u) => [u.id, { x: u.x, y: u.y }]));
  const casters = new Map<number, number>();
  let source: string | null = null;
  let now = 0;
  // Marks that belong to a hit start with its impact, not after it.
  let anchor = 0;
  const popups = new Map<number, number>();

  const sequential = (beat: Unstarted): void => {
    beats.push({ ...beat, start: now } as Beat);
    anchor = now;
    now += beat.duration;
  };
  const parallel = (beat: Unstarted, offset = 0): void => {
    beats.push({ ...beat, start: anchor + offset } as Beat);
  };
  const popup = (unit: number, text: string, tone: 'damage' | 'heal' | 'status', amount = 0): void => {
    const where = at.get(unit);
    if (!where) return;
    // Several popups on one unit stagger so each can be read.
    const n = popups.get(unit) ?? 0;
    popups.set(unit, n + 1);
    parallel({ kind: 'popup', duration: PACE.popup, at: where, text, tone, unit, amount }, n * 120);
  };

  for (const e of events) {
    switch (e.kind) {
      case 'cast.begun': {
        casters.set(e.cause, e.caster);
        popups.clear();
        const where = at.get(e.caster);
        if (where) sequential({ kind: 'cast', duration: PACE.cast, at: where, source: null });
        break;
      }
      case 'clause.begun':
        source = e.source;
        break;
      case 'footprint': {
        if (e.tiles.length === 0) break;
        const caster = at.get(casters.get(e.cause) ?? -1);
        if (caster && e.path.length === 0) {
          const far = e.tiles.reduce((best, t) => (distance(caster, t) > distance(caster, best) ? t : best), e.tiles[0]!);
          sequential({ kind: 'travel', duration: Math.max(PACE.minTravel, PACE.perTile * distance(caster, far)), from: caster, to: far, source });
        }
        sequential({ kind: 'impact', duration: PACE.impact, tiles: e.tiles, source });
        break;
      }
      case 'struck':
        popups.clear();
        sequential({ kind: 'impact', duration: PACE.impact, tiles: [e.at], source: null });
        break;
      case 'damage':
        popup(e.unit, `−${e.amount}`, 'damage', e.amount);
        break;
      case 'healed':
        popup(e.unit, `+${e.amount}`, 'heal', e.amount);
        break;
      case 'status.applied':
        popup(e.unit, STATUS_NAMES[e.status], 'status');
        break;
      case 'terrain.created':
      case 'terrain.reacted':
        parallel({ kind: 'pulse', duration: PACE.pulse, at: e.at });
        break;
      case 'moved':
      case 'displaced':
        sequential({ kind: 'move', duration: PACE.perStep * Math.max(1, distance(e.from, e.to)), unit: e.unit, from: e.from, to: e.to });
        at.set(e.unit, e.to);
        break;
      case 'died': {
        const where = at.get(e.unit);
        if (where) parallel({ kind: 'death', duration: PACE.death, unit: e.unit, at: where }, PACE.impact / 2);
        break;
      }
      case 'intent.executed':
        now += PACE.beat;
        popups.clear();
        break;
      default:
        break;
    }
  }

  if (!motion) {
    // The same marks, held still; nothing travels, slides or fades.
    const still = beats
      .filter((b) => b.kind === 'popup' || b.kind === 'impact' || b.kind === 'pulse')
      .map((b) => ({ ...b, start: 0, duration: PACE.still }) as Beat);
    return { beats: still, duration: still.length > 0 ? PACE.still : 0, motion };
  }
  const end = beats.reduce((max, b) => Math.max(max, b.start + b.duration), 0);
  return { beats, duration: end, motion };
}

export type Mark =
  | { readonly kind: 'cast'; readonly at: Coord; readonly progress: number }
  | { readonly kind: 'travel'; readonly from: Coord; readonly to: Coord; readonly progress: number; readonly source: string | null }
  | { readonly kind: 'impact'; readonly tiles: readonly Coord[]; readonly progress: number; readonly source: string | null }
  | { readonly kind: 'popup'; readonly at: Coord; readonly text: string; readonly tone: 'damage' | 'heal' | 'status'; readonly progress: number }
  | { readonly kind: 'pulse'; readonly at: Coord; readonly progress: number };

export interface Frame {
  /** Where units are drawn instead of their final tile, mid-slide. Fractional tiles. */
  readonly positions: ReadonlyMap<number, { readonly x: number; readonly y: number }>;
  /** Units that died this action, still on the board until their death beat ends. */
  readonly ghosts: readonly { readonly unit: SceneUnit; readonly alpha: number }[];
  readonly marks: readonly Mark[];
  /** Whether movement is animated (false: marks are drawn still). */
  readonly motion: boolean;
  /** Units flashing from a hit, 1 at the moment of the hit fading to 0. Empty without motion. */
  readonly hits: ReadonlyMap<number, number>;
  /** How hard the board shakes now, in tiles; 0 unless a big hit just landed. */
  readonly shake: number;
}

/** The share of a hit's popup during which the unit flashes and the board may shake. */
const FLASH = 0.3;
/** Damage from one hit that shakes the board. */
export const SHAKE_DAMAGE = 8;
const SHAKE_TILES = 0.06;

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

/** What to draw `t` milliseconds into a timeline. `fallen` are the units that die in it, as they stood before. */
export function frameAt(timeline: Timeline, t: number, fallen: readonly SceneUnit[]): Frame {
  const positions = new Map<number, { x: number; y: number }>();
  if (timeline.motion) {
    const moves = new Map<number, Extract<Beat, { kind: 'move' }>[]>();
    for (const b of timeline.beats) if (b.kind === 'move') moves.set(b.unit, [...(moves.get(b.unit) ?? []), b]);
    for (const [unit, list] of moves) {
      let pos: Coord = list[0]!.from;
      for (const m of list) {
        if (t < m.start) break;
        const k = clamp01((t - m.start) / m.duration);
        pos = { x: m.from.x + (m.to.x - m.from.x) * k, y: m.from.y + (m.to.y - m.from.y) * k };
      }
      if (t < list[list.length - 1]!.start + list[list.length - 1]!.duration) positions.set(unit, pos);
    }
  }

  const ghosts = timeline.motion
    ? fallen.flatMap((unit) => {
        const death = timeline.beats.find((b): b is Extract<Beat, { kind: 'death' }> => b.kind === 'death' && b.unit === unit.id);
        if (!death || t >= death.start + death.duration) return [];
        const alpha = t < death.start ? 1 : 1 - clamp01((t - death.start) / death.duration);
        const where = positions.get(unit.id) ?? death.at;
        return [{ unit: { ...unit, x: where.x, y: where.y }, alpha }];
      })
    : [];

  const marks: Mark[] = [];
  for (const b of timeline.beats) {
    if (t < b.start || t >= b.start + b.duration) continue;
    const progress = timeline.motion ? clamp01((t - b.start) / b.duration) : 0;
    switch (b.kind) {
      case 'cast':
        marks.push({ kind: 'cast', at: b.at, progress });
        break;
      case 'travel':
        marks.push({ kind: 'travel', from: b.from, to: b.to, progress, source: b.source });
        break;
      case 'impact':
        marks.push({ kind: 'impact', tiles: b.tiles, progress, source: b.source });
        break;
      case 'popup':
        marks.push({ kind: 'popup', at: b.at, text: b.text, tone: b.tone, progress });
        break;
      case 'pulse':
        marks.push({ kind: 'pulse', at: b.at, progress });
        break;
      default:
        break;
    }
  }
  const hits = new Map<number, number>();
  let shake = 0;
  if (timeline.motion) {
    for (const b of timeline.beats) {
      if (b.kind !== 'popup' || b.tone !== 'damage' || t < b.start) continue;
      const k = (t - b.start) / b.duration;
      if (k >= FLASH) continue;
      const strength = 1 - k / FLASH;
      hits.set(b.unit, Math.max(hits.get(b.unit) ?? 0, strength));
      if (b.amount >= SHAKE_DAMAGE) shake = Math.max(shake, strength * SHAKE_TILES);
    }
  }
  return { positions, ghosts, marks, motion: timeline.motion, hits, shake };
}
