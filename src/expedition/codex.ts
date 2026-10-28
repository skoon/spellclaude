import type { Glyph } from '../api/editor';
import type { TacticsEvent } from '../tactics/events';
import { glyphKey } from './inventory';
import { SCHEMA_VERSION, type CodexRecord, type ExpeditionState, type Profile } from './types';

/**
 * The Codex and Insight (GAME_DESIGN.md §4.5). Insight comes from discovery,
 * not victory: a run that dies early but witnesses new laws still progresses.
 * Anything witnessed counts — reactions an enemy set off included.
 */

export const INSIGHT = { reaction: 1, glyph: 1, enemy: 2, warden: 5 } as const;

export type CodexKind = keyof CodexRecord;

const VALUE: Readonly<Record<CodexKind, number>> = { reactions: INSIGHT.reaction, glyphs: INSIGHT.glyph, enemies: INSIGHT.enemy };

export const emptyRecord = (): CodexRecord => ({ reactions: [], enemies: [], glyphs: [] });

export const newProfile = (): Profile => ({
  schemaVersion: SCHEMA_VERSION,
  codex: emptyRecord(),
  insight: 0,
  disciplines: ['hearthwright'],
  runs: 0,
  wardensDefeated: 0,
  revealed: [],
  fullGrammar: false,
});

/** `source:from:reaction`, e.g. `lightning:puddle:conduct`. */
export const reactionKey = (e: Extract<TacticsEvent, { kind: 'terrain.reacted' }>): string => `${e.source}:${e.from}:${e.reaction}`;

/** Record one entry. New to the profile: Insight is earned and the run notes it. Mutates both. */
export function record(profile: Profile, run: ExpeditionState, kind: CodexKind, key: string): boolean {
  if (profile.codex[kind].includes(key)) return false;
  profile.codex[kind].push(key);
  run.recorded[kind].push(key);
  profile.insight += VALUE[kind];
  run.insightEarned += VALUE[kind];
  return true;
}

/** What a Discipline starts you with is known, not discovered: into the Codex, but no Insight and no mention in the run. */
export function knowGlyphs(profile: Profile, glyphs: readonly Glyph[]): void {
  for (const g of glyphs) if (!profile.codex.glyphs.includes(glyphKey(g))) profile.codex.glyphs.push(glyphKey(g));
}

export const recordGlyphs = (profile: Profile, run: ExpeditionState, glyphs: readonly Glyph[]): void => {
  for (const g of glyphs) record(profile, run, 'glyphs', glyphKey(g));
};

/** Everything a stretch of combat showed you. */
export function recordEvents(profile: Profile, run: ExpeditionState, events: readonly TacticsEvent[]): void {
  for (const event of events) {
    if (event.kind === 'terrain.reacted') record(profile, run, 'reactions', reactionKey(event));
  }
}

export function recordWarden(profile: Profile, run: ExpeditionState): void {
  profile.wardensDefeated += 1;
  profile.insight += INSIGHT.warden;
  run.insightEarned += INSIGHT.warden;
}
