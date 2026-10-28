'use client';

import { previewDrop, type ClausePath, type Glyph, type Incantation } from '@engine/api';
import { FAMILY_LABELS, FAMILY_ORDER, allGlyphs, glyphKey, type Family } from '@/lib/glyphs';
import { GlyphChip } from './GlyphChip';
import styles from './scriptorium.module.css';

interface SatchelProps {
  readonly family: Family;
  readonly onFamily: (family: Family) => void;
  readonly armed: Glyph | null;
  readonly onArm: (glyph: Glyph | null) => void;
  /** The slot last focused, so the satchel can grey out what won't fit there. */
  readonly focus: { readonly path: ClausePath; readonly family: Family } | null;
  readonly spell: Incantation;
  readonly fitsOnly: boolean;
  readonly onFitsOnly: (value: boolean) => void;
  /** In an expedition, only glyphs you own appear, each with how many are left to place. */
  readonly stock?: { readonly owned: ReadonlyMap<string, number>; readonly left: ReadonlyMap<string, number> };
  /** The families whose slots the editor shows (Apprentice mode). */
  readonly families: readonly Family[];
}

export function Satchel({ family, onFamily, armed, onArm, focus, spell, fitsOnly, onFitsOnly, stock, families }: SatchelProps) {
  const glyphs = stock ? allGlyphs(family).filter((g) => (stock.owned.get(glyphKey(g)) ?? 0) > 0) : allGlyphs(family);
  const left = (glyph: Glyph): number | undefined => (stock ? (stock.left.get(glyphKey(glyph)) ?? 0) : undefined);
  const fits = (glyph: Glyph): boolean => {
    if (!focus || focus.family !== family) return true;
    if (focus.family === 'trigger' && focus.path.length === 0) return false;
    return previewDrop(spell, focus.path, glyph).allowed;
  };
  const shown = fitsOnly ? glyphs.filter(fits) : glyphs;

  return (
    <section className={styles.satchel} aria-labelledby="satchel-title">
      <h2 id="satchel-title" className={styles.panelTitle}>
        Glyph satchel
      </h2>

      <div className={styles.familyTabs} role="group" aria-label="Glyph family">
        {FAMILY_ORDER.filter((f) => families.includes(f)).map((f) => (
          <button key={f} type="button" className={styles.familyTab} aria-pressed={f === family} onClick={() => onFamily(f)}>
            {FAMILY_LABELS[f]}
          </button>
        ))}
      </div>

      <label className={styles.fitsToggle}>
        <input type="checkbox" id="fits-only" checked={fitsOnly} onChange={(e) => onFitsOnly(e.target.checked)} />
        Only glyphs that fit the selected slot
      </label>

      <p className={styles.hint} id="satchel-hint">
        {stock ? 'These are the glyphs you own. ' : ''}Drag a glyph onto a slot — or press it, then press the slot.
      </p>

      <ul className={styles.chipList} aria-describedby="satchel-hint">
        {shown.map((glyph) => {
          const isArmed = armed !== null && glyphKey(armed) === glyphKey(glyph);
          return (
            <li key={glyphKey(glyph)}>
              <GlyphChip glyph={glyph} armed={isArmed} dimmed={!fits(glyph) || left(glyph) === 0} count={left(glyph)} onActivate={() => onArm(isArmed ? null : glyph)} />
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className={styles.hint}>{glyphs.length === 0 ? 'You own no glyphs of this family yet.' : 'Nothing in this family fits that slot.'}</p>}
    </section>
  );
}
