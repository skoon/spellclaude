import { SOURCES, TERRAIN_NAMES, type NodeKind } from '@engine/api';

/** Words for the expedition's data, shared by its screens. */

export const NODE_LABELS: Readonly<Record<NodeKind, string>> = {
  skirmish: 'Skirmish',
  elite: 'Elite',
  discovery: 'Discovery',
  scriptorium: 'Scriptorium',
  warden: 'Warden',
};

export const NODE_SUMMARIES: Readonly<Record<NodeKind, string>> = {
  skirmish: 'A fight. 1–2 glyphs and 8–12 Ink.',
  elite: 'A harder fight. A rare glyph and 20 Ink.',
  discovery: 'Something in the stacks, and a choice about it.',
  scriptorium: 'Rest, and rewrite your whole grimoire.',
  warden: 'The Drowned Lexicon.',
};

/** Short marks for the map; the label always travels with them. */
export const NODE_MARKS: Readonly<Record<NodeKind, string>> = {
  skirmish: '⚔',
  elite: '✠',
  discovery: '?',
  scriptorium: '✎',
  warden: '♛',
};

/** `lightning:puddle:conduct` → "Lightning on standing water: conduct". */
export function describeReaction(key: string): string {
  const [source, from, reaction] = key.split(':');
  const sourceName = SOURCES[source as keyof typeof SOURCES]?.name ?? source;
  const terrain = TERRAIN_NAMES[from as keyof typeof TERRAIN_NAMES] ?? from;
  return `${sourceName} on ${terrain}: ${reaction}`;
}
