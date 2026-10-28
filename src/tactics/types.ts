import type { Direction } from '../grid/coords';
import type { RegionalLaw } from '../grammar/law';
import type { AirKind, ClausePath, Condition, GroundKind, Incantation, SourceId, StatusId } from '../grammar/types';

/**
 * Battle state for the v2 rules.
 *
 * Everything here is plain data — no classes, no maps, no functions — so a
 * whole battle can be copied with `structuredClone`. That is what lets
 * `previewCast` run the real resolver on a copy and show the player exactly
 * what will happen, and what lets the React client treat state as snapshots.
 */

/** `fixture`: an interactable object (lever, brazier) — blocks movement, not sight, can't be destroyed. */
export type TileKind = 'floor' | 'wall' | 'crate' | 'shelf' | 'chasm' | 'fixture';

export interface GroundEffect {
  kind: GroundKind;
  /** Rounds left; `null` for permanent terrain. */
  remaining: number | null;
  /** Curtain walls: the Source and potency applied to anything crossing. */
  source: SourceId | null;
  potency: number;
  /** What returns when this expires — a frozen permanent channel thaws back to water. */
  restores: GroundKind | null;
}

export interface AirEffect {
  kind: AirKind;
  remaining: number | null;
  /** Gust lanes push along this heading. */
  heading: Direction | null;
}

/** A solid spell wall segment (Stone, Frost, Life) standing on a tile. */
export interface Structure {
  source: SourceId;
  remaining: number;
  integrity: number;
}

export interface Tile {
  kind: TileKind;
  elevation: number;
  /** Destructible objects only. */
  integrity: number | null;
  ground: GroundEffect | null;
  air: AirEffect | null;
  structure: Structure | null;
}

export interface Board {
  width: number;
  height: number;
  /** Row-major: `tiles[y * width + x]`. */
  tiles: Tile[];
}

export type Team = 'player' | 'hostile' | 'neutral';

export type UnitKind = 'apostate' | 'enemy' | 'construct' | 'dummy';

export interface StatusState {
  /** Rounds left; `null` until consumed (Staggered, Rot). */
  remaining: number | null;
  /** Chill (1–2) and Rot (1–5) escalate; everything else stays at 1. */
  stacks: number;
}

export interface SpellSlot {
  id: string;
  incantation: Incantation;
  cooldown: number;
  /** Casts this encounter, for repetition strain. */
  casts: number;
}

export type AiTier = 'mindless' | 'cunning';

/** How an ability is announced and carried out (GAME_DESIGN.md §3.4). */
export type IntentStyle = 'strike' | 'lock_on' | 'channel';

/**
 * How a unit strikes out glyphs: the Source of its target's most-cast spell
 * (the Bound Tome), or every Behavior at once (the Drowned Lexicon).
 */
export type RedactStyle = 'favourite_source' | 'behaviors';

/** A glyph struck out by countermagic: no spell containing it can be cast until it lapses. */
export interface Redaction {
  family: 'source' | 'form' | 'behavior' | 'trigger' | 'inflection';
  /** A glyph id, or `*` for the whole family. */
  id: string;
  remaining: number;
  /** The unit holding the glyph struck out; killing it lifts the redaction. */
  by: number;
}

export interface Unit {
  id: number;
  name: string;
  glyph: string;
  team: Team;
  kind: UnitKind;
  x: number;
  y: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  ap: number;
  apMax: number;
  mana: number;
  manaMax: number;
  manaRegen: number;
  flux: number;
  composure: number;
  fluxDecay: number;
  statuses: Partial<Record<StatusId, StatusState>>;
  anchored: boolean;
  /** Sources this unit takes half damage from. */
  resist: SourceId[];
  spells: SpellSlot[];
  /** Basic Strike damage against an adjacent unit. */
  strike: number;
  /** `null` for units a player controls. */
  ai: AiTier | null;
  /** Per spell slot id: how that ability is telegraphed. Defaults to `strike`. */
  intentStyles: Record<string, IntentStyle>;
  /** Warded front: damage arriving from this side is halved. */
  facing: Direction | null;
  /** Terrain left where this unit dies (an Inkling leaves ink). */
  deathGround: GroundKind | null;
  /** Can channel Redact, and how; `null` for most units. */
  redacts: RedactStyle | null;
  redactions: Redaction[];
}

/** Where a clause came from and which way it is pointing. */
export interface Aim {
  origin: { x: number; y: number };
  target: { x: number; y: number };
  heading: Direction;
}

/** A clause waiting in the Resolution Queue, or parked on the board for later. */
export interface QueuedClause {
  cause: number;
  generation: number;
  caster: number;
  incantation: Incantation;
  path: ClausePath;
  aim: Aim;
  /** The unit the triggering event concerned, if any. */
  anchorUnit: number | null;
  /** Consume this before resolving, for +3 potency; fizzle if it's already gone. */
  consume: { unit: number | null; status: StatusId | null; tile: { x: number; y: number } | null; terrain: string | null } | null;
  /** Extra potency multiplier from a Paradox Surge (primary only). */
  surge: boolean;
  /** A Paradox Wild outcome swapped the Source. */
  sourceOverride: SourceId | null;
}

export type Persistent =
  | {
      id: number;
      kind: 'zone';
      clause: QueuedClause;
      tiles: { x: number; y: number }[];
      remaining: number;
      /** Units this zone has already struck once, for On Impact. */
      struck: number[];
      /** Radius-0 lingering zones never echo. */
      lingering: boolean;
      potency: number;
    }
  | {
      id: number;
      kind: 'trap';
      clause: QueuedClause;
      x: number;
      y: number;
      remaining: number;
    }
  | {
      id: number;
      kind: 'delayed';
      clause: QueuedClause;
      fireRound: number;
      /** Checked when it fires — conditions see the moment their trigger happens. */
      condition: Condition | null;
    };

export interface CauseRecord {
  /** `${pathKey}|${targetKey}` pairs that have already echoed. */
  echoed: string[];
  /** Tiles that have already reacted to this cause. */
  reacted: string[];
  /** Queue entries resolved for this cause. */
  entries: number;
}

export interface BattleState {
  board: Board;
  units: Unit[];
  round: number;
  seed: string;
  nextUnitId: number;
  nextCause: number;
  nextPersistentId: number;
  persistents: Persistent[];
  causes: Record<number, CauseRecord>;
  /** The Folio's Regional Law, if this fight is in one; the Testing Arena has none. */
  law: RegionalLaw | null;
}
