import type { Glyph } from '../api/editor';
import type { EncounterState } from '../encounter/types';
import type { Incantation } from '../grammar/types';
import type { Feature } from './apprentice';
import type { TacticsEvent } from '../tactics/events';

/**
 * Expedition state (GAME_DESIGN.md §4): one run across a Folio, and the
 * profile that outlives it. Plain data throughout, like the battle, so a run
 * can be cloned, saved to storage and restored without ceremony.
 */

/** Bumped whenever saved state changes shape; older saves are refused, never half-read. */
export const SCHEMA_VERSION = 3;

export type FolioId = 'drowned_archive';

export type DisciplineId = 'hearthwright' | 'tidebinder';

export type NodeKind = 'skirmish' | 'elite' | 'discovery' | 'scriptorium' | 'merchant' | 'cache' | 'warden';

export interface MapNode {
  id: string;
  /** 0 is the entry fight, the last layer the Warden. */
  layer: number;
  /** Left-to-right position within the layer; edges never cross. */
  column: number;
  kind: NodeKind;
  /** Ids of the nodes this one leads to, in the next layer. */
  next: string[];
}

export interface FolioMap {
  layers: number;
  nodes: MapNode[];
}

/** Something a Merchant sells: a glyph, or a healing draught. Each is sold once. */
export type Ware =
  | { kind: 'glyph'; glyph: Glyph; price: number; sold: boolean }
  | { kind: 'draught'; heal: number; price: number; sold: boolean };

/** One line of the style bounty a fight paid, on top of its loot. */
export interface Bounty {
  reason: string;
  ink: number;
}

/** What the current fight has shown so far, for the style bounty. */
export interface StyleTally {
  /** HP when the fight began. */
  startHp: number;
  /** Kills past the first, summed over every single cast. */
  extraKills: number;
  /** Terrain reactions set off during your own actions. */
  reactions: number;
}

/** Where the run is between clicks. Every screen of the expedition is one of these. */
export type Stage =
  | { kind: 'map' }
  | { kind: 'encounter'; node: string }
  | { kind: 'loot'; node: string; ink: number; glyphs: Glyph[]; then: 'margin_note' | 'map'; bounty: Bounty[] }
  | { kind: 'merchant'; node: string; wares: Ware[] }
  | { kind: 'cache'; node: string; glyphs: Glyph[] }
  | { kind: 'margin_note' }
  | { kind: 'discovery'; node: string; event: string }
  | { kind: 'scriptorium'; node: string; rested: boolean }
  | { kind: 'over'; outcome: 'victory' | 'defeat' };

/** Keys recorded in the Codex: `source:terrain:reaction`, enemy names, `family:id` glyph keys. */
export interface CodexRecord {
  reactions: string[];
  enemies: string[];
  glyphs: string[];
}

export interface PostMortem {
  /** Who landed the killing blow, if a unit did. */
  killer: string | null;
  /** One line: what killed you. */
  cause: string;
  /** The resolution that killed you, event by event, for step-through replay. */
  chain: TacticsEvent[];
  round: number;
  encounter: string;
  /** The Apostate's marginal note: the rule most worth knowing next time. */
  note: string;
}

export interface ExpeditionState {
  schemaVersion: number;
  seed: string;
  folio: FolioId;
  discipline: DisciplineId;
  map: FolioMap;
  /** The node you are at or last left; `null` before the entry. */
  position: string | null;
  visited: string[];
  hp: number;
  maxHp: number;
  /** Grimoire slots. Empty slots hold a blank incantation. */
  grimoire: Incantation[];
  /** Loose glyphs. Every glyph you own is either here or inside exactly one spell. */
  satchel: Glyph[];
  ink: number;
  stage: Stage;
  encounter: EncounterState | null;
  /** New to the Codex during this run — the Post-Mortem shows it. */
  recorded: CodexRecord;
  insightEarned: number;
  postmortem: PostMortem | null;
  /** The first run of a profile: the tutorial kit and the scripted opening fights. */
  apprentice: boolean;
  /** Fights entered so far this run. */
  fights: number;
  /** What the current screen teaches, if anything. */
  lesson: string | null;
  /** The current fight's style tally; `null` outside a fight. */
  style: StyleTally | null;
}

export interface Profile {
  schemaVersion: number;
  codex: CodexRecord;
  insight: number;
  disciplines: DisciplineId[];
  runs: number;
  wardensDefeated: number;
  /** Editor features revealed so far (Apprentice mode). */
  revealed: Feature[];
  /** Show every slot, whatever has been revealed. On by default from the second run. */
  fullGrammar: boolean;
}

/** Everything the client holds: the profile always, a run while one is under way. */
export interface Session {
  profile: Profile;
  run: ExpeditionState | null;
}
