import type { Glyph } from '../api/editor';
import { err, ok, type Result } from '../core/result';
import { walkLinks, type Incantation } from '../grammar/types';

/**
 * Glyph ownership (GAME_DESIGN.md §4.2): each glyph you own sits in exactly one
 * place — loose in the Satchel, or inside one spell. Editing moves glyphs
 * between the two; only rewards and dismantling change what you own.
 *
 * Nothing here tracks glyphs incrementally. Every check recomputes from the
 * grimoire itself, so the invariant cannot drift.
 */

export const SATCHEL_LIMIT = 12;
export const DISMANTLE_INK = 3;

export const glyphKey = (g: Glyph): string => `${g.family}:${g.id}`;

export function glyphFromKey(key: string): Glyph {
  const [family, id] = key.split(':');
  if (!family || !id) throw new Error(`Malformed glyph key '${key}'`);
  return { family, id } as Glyph;
}

/** Every glyph an incantation is written with. Conditions and delays are free; they are grammar, not glyphs. */
export function glyphsOf(incantation: Incantation): Glyph[] {
  const out: Glyph[] = [];
  const clauseGlyphs = (c: Incantation['primary']): void => {
    if (c.source) out.push({ family: 'source', id: c.source });
    if (c.form) out.push({ family: 'form', id: c.form });
    for (const id of c.behaviors) out.push({ family: 'behavior', id });
    for (const id of c.inflections) out.push({ family: 'inflection', id });
  };
  clauseGlyphs(incantation.primary);
  for (const { link } of walkLinks(incantation)) {
    if (link.trigger) out.push({ family: 'trigger', id: link.trigger });
    clauseGlyphs(link.clause);
  }
  return out;
}

export function countGlyphs(glyphs: readonly Glyph[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const g of glyphs) counts.set(glyphKey(g), (counts.get(glyphKey(g)) ?? 0) + 1);
  return counts;
}

/** `a − b` as multisets. Returns what `a` has that `b` does not cover. */
export function subtract(a: readonly Glyph[], b: readonly Glyph[]): Glyph[] {
  const remaining = countGlyphs(b);
  const out: Glyph[] = [];
  for (const g of a) {
    const k = glyphKey(g);
    const n = remaining.get(k) ?? 0;
    if (n > 0) remaining.set(k, n - 1);
    else out.push(g);
  }
  return out;
}

export const grimoireGlyphs = (grimoire: readonly Incantation[]): Glyph[] => grimoire.flatMap(glyphsOf);

/** Everything the player owns. */
export const ownedGlyphs = (satchel: readonly Glyph[], grimoire: readonly Incantation[]): Glyph[] => [...satchel, ...grimoireGlyphs(grimoire)];

export type RewriteRejection = 'missing_glyphs' | 'satchel_full' | 'slot_count' | 'too_many_changes';

export interface Rewrite {
  /** The Satchel after the new grimoire takes what it needs. */
  readonly satchel: Glyph[];
}

/**
 * A full rewrite (at a Scriptorium): any grimoire you can write from what you
 * own. Glyphs you take out return to the Satchel, which must still fit.
 */
export function checkRewrite(satchel: readonly Glyph[], before: readonly Incantation[], after: readonly Incantation[]): Result<Rewrite, RewriteRejection> {
  if (after.length !== before.length) return err<RewriteRejection>('slot_count');
  const owned = ownedGlyphs(satchel, before);
  const needed = grimoireGlyphs(after);
  if (subtract(needed, owned).length > 0) return err<RewriteRejection>('missing_glyphs');
  const rest = subtract(owned, needed);
  if (rest.length > SATCHEL_LIMIT) return err<RewriteRejection>('satchel_full');
  return ok({ satchel: rest });
}

/**
 * A Margin Note (after a fight): one glyph added, removed or swapped, in one
 * spell. Renaming is free and does not count.
 */
export function checkMarginNote(satchel: readonly Glyph[], before: readonly Incantation[], after: readonly Incantation[]): Result<Rewrite, RewriteRejection> {
  const rewrite = checkRewrite(satchel, before, after);
  if (!rewrite.ok) return rewrite;
  let touched = 0;
  for (let i = 0; i < before.length; i++) {
    const was = glyphsOf(before[i]!);
    const now = glyphsOf(after[i]!);
    const added = subtract(now, was).length;
    const removed = subtract(was, now).length;
    if (added === 0 && removed === 0) continue;
    touched += 1;
    if (touched > 1 || added > 1 || removed > 1) return err<RewriteRejection>('too_many_changes');
  }
  return rewrite;
}
