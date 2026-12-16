'use client';

import type { ExpeditionState, Glyph } from '@engine/api';
import { glyphInfo } from '@/lib/glyphs';
import { GlyphTag, RunStatus } from './parts';
import { PageHeader } from '../shell/PageHeader';
import styles from './expedition.module.css';

interface CacheProps {
  readonly run: ExpeditionState;
  readonly glyphs: readonly Glyph[];
  readonly onChoose: (index: number) => void;
}

/** A Sealed Cache: three glyphs behind glass, and room to take one. */
export function Cache({ run, glyphs, onChoose }: CacheProps) {
  return (
    <section className={styles.screen} aria-labelledby="cache-title">
      <PageHeader eyebrow="Sealed Cache" title="Three clauses under glass" titleId="cache-title" />
      <RunStatus run={run} />
      <p className={styles.prose}>The seal will let one go. Choose it; the others sink back into the stacks.</p>
      <ul className={styles.options} aria-label="Glyphs in the cache">
        {glyphs.map((g, i) => (
          <li key={i}>
            <button type="button" aria-label={`Take ${glyphInfo(g).name}`} onClick={() => onChoose(i)}>
              <GlyphTag glyph={g} />
              <span>{glyphInfo(g).summary}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
