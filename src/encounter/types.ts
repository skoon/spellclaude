import type { Coord } from '../tactics/events';
import type { BattleState } from '../tactics/types';

/**
 * Encounter state: a battle plus everything the turn structure adds on top —
 * published enemy intents, interactable fixtures, whose turn it is, and how it
 * ended. Plain data, like the battle, so the client can treat it as snapshots.
 */

/**
 * How an intent is carried out (GAME_DESIGN.md §3.4).
 * - `strike`: a spell aimed at a tile. Displace the caster and it re-paths from where it now stands.
 * - `lock_on`: a spell aimed at a unit. It follows the unit; break sight or reach to lose it.
 * - `channel`: begins on the enemy's turn, resolves on its next — two chances to interrupt.
 * - `basic`: a Basic Strike on an adjacent tile.
 * - `redact`: countermagic against a unit's glyph.
 * - `move`, `wait`: repositioning, or nothing worth doing.
 */
export type IntentKind = 'strike' | 'lock_on' | 'channel' | 'basic' | 'redact' | 'move' | 'wait';

export interface Intent {
  unit: number;
  /** Execution order, from 1. */
  order: number;
  kind: IntentKind;
  /** Spell slot id for spells; `null` for basic strikes, redaction, moves and waits. */
  slot: string | null;
  /** Where the unit stood when this was planned or last reconciled. */
  origin: Coord;
  moveTo: Coord | null;
  path: Coord[];
  /** Tile aimed at (strike, channel, basic). */
  target: Coord | null;
  /** Unit followed (lock-on, redact). */
  lockOn: number | null;
  /** Tiles the player should expect to be hit — the warning overlay. */
  affected: Coord[];
  estimatedDamage: number;
  /** Channels: begun on an earlier enemy turn, resolving on this one. */
  channelStarted: boolean;
  description: string;
}

export type FixtureKind = 'lever' | 'brazier';

export interface Fixture {
  id: string;
  kind: FixtureKind;
  label: string;
  x: number;
  y: number;
  used: boolean;
  /** Lever: the tiles it drains. Brazier: unused (it ignites around itself). */
  tiles: Coord[];
}

export type Phase = 'player' | 'enemy' | 'over';

/**
 * What winning means (GAME_DESIGN.md §4.4). Losing the Apostate always loses.
 * - `rout`: every hostile down.
 * - `survive`: still standing when round `rounds` ends — or rout them first.
 * - `protect`: rout, while the `ward` unit lives; if it falls, you lose.
 */
export type Goal = { kind: 'rout' } | { kind: 'survive'; rounds: number } | { kind: 'protect'; ward: number };

/**
 * A rising tide on a clock: at the start of round `nextRound`, and every
 * `every` rounds after, the next row in `rows` floods. Raised tiles stay dry.
 */
export interface Tide {
  every: number;
  nextRound: number;
  rows: number[];
}

export interface EncounterState {
  id: string;
  name: string;
  /** How the goal reads to the player. */
  objective: string;
  goal: Goal;
  tide: Tide | null;
  /** A scripted fight's teaching line, shown under the objective. */
  lesson?: string;
  battle: BattleState;
  player: number;
  intents: Intent[];
  fixtures: Fixture[];
  phase: Phase;
  outcome: 'victory' | 'defeat' | null;
}
