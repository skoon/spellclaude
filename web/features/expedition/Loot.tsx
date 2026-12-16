'use client';

import { DISMANTLE_INK, SATCHEL_LIMIT, type ExpeditionState, type Glyph, type Stage } from '@engine/api';
import { useState } from 'react';
import { glyphInfo } from '@/lib/glyphs';
import { GlyphTag, RunStatus } from './parts';
import { PageHeader } from '../shell/PageHeader';
import styles from './expedition.module.css';

interface LootProps {
  readonly run: ExpeditionState;
  readonly loot: Extract<Stage, { kind: 'loot' }>;
  /** Indices into the Satchel with the new glyphs appended. */
  readonly onTake: (dismantle: number[]) => void;
}

/**
 * What a fight or Discovery paid. The Satchel holds twelve; anything past that
 * has to be broken down into Ink before you can move on, and you choose which.
 */
export function Loot({ run, loot, onTake }: LootProps) {
  const combined: Glyph[] = [...run.satchel, ...loot.glyphs];
  const over = Math.max(0, combined.length - SATCHEL_LIMIT);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const enough = chosen.size >= over;

  const toggle = (i: number) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <section className={styles.screen} aria-labelledby="loot-title">
      <PageHeader eyebrow="Spoils" title={loot.glyphs.length > 0 ? 'Glyphs recovered' : 'Ink recovered'} titleId="loot-title" />
      <RunStatus run={run} />

      <div className={styles.panel}>
        {loot.ink > 0 && <p className={styles.lead}>+{loot.ink} Ink</p>}
        {loot.bounty.length > 0 && (
          <section aria-labelledby="bounty-title">
            <h2 id="bounty-title" className={styles.panelTitle}>
              Style bounty · +{loot.bounty.reduce((sum, b) => sum + b.ink, 0)} Ink
            </h2>
            <ul className={styles.bounty}>
              {loot.bounty.map((b) => (
                <li key={b.reason}>
                  <span>{b.reason}</span>
                  <strong>+{b.ink}</strong>
                </li>
              ))}
            </ul>
          </section>
        )}
        {loot.glyphs.length > 0 && (
          <ul className={styles.tagList} aria-label="New glyphs">
            {loot.glyphs.map((g, i) => (
              <li key={i}>
                <GlyphTag glyph={g} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {over > 0 && (
        <fieldset className={styles.panel}>
          <legend>
            Your Satchel holds {SATCHEL_LIMIT}. Choose {over} to dismantle, for {DISMANTLE_INK} Ink each.
          </legend>
          <ul className={styles.checkList}>
            {combined.map((g, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" id={`dismantle-${i}`} checked={chosen.has(i)} onChange={() => toggle(i)} />
                  {glyphInfo(g).name} <span className={styles.muted}>({g.family}{i >= run.satchel.length ? ', new' : ''})</span>
                </label>
              </li>
            ))}
          </ul>
          <p className={styles.muted} aria-live="polite">
            {chosen.size} chosen{chosen.size > 0 ? `: +${chosen.size * DISMANTLE_INK} Ink` : ''}.
          </p>
        </fieldset>
      )}

      <div className={styles.actions}>
        <button type="button" data-primary disabled={!enough} onClick={() => onTake([...chosen].sort((a, b) => a - b))}>
          {over > 0 ? 'Dismantle and take the rest' : 'Take it all'}
        </button>
        {!enough && <p className={styles.muted}>Choose {over - chosen.size} more to make room.</p>}
      </div>
    </section>
  );
}
