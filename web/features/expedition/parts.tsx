'use client';

import type { ExpeditionState, Glyph } from '@engine/api';
import { SATCHEL_LIMIT } from '@engine/api';
import { glyphInfo, sourceColor } from '@/lib/glyphs';
import styles from './expedition.module.css';

/** A glyph named and striped by family, for lists that are read rather than dragged. */
export function GlyphTag({ glyph }: { glyph: Glyph }) {
  const info = glyphInfo(glyph);
  return (
    <span
      className={styles.glyphTag}
      data-family={glyph.family}
      style={{ ['--stripe' as string]: glyph.family === 'source' ? sourceColor(glyph.id) : 'var(--lapis)' }}
      title={info.summary}
    >
      {info.name}
      <span className={styles.family}>{glyph.family}</span>
    </span>
  );
}

/** What the run is carrying: HP, Ink, how full the Satchel is, and how far in you are. */
export function RunStatus({ run }: { run: ExpeditionState }) {
  const layer = run.position ? Number(run.position.split('-')[0]) + 1 : 0;
  return (
    <dl className={styles.status} aria-label="Expedition">
      <div>
        <dt>HP</dt>
        <dd>
          {run.hp}/{run.maxHp}
        </dd>
      </div>
      <div>
        <dt>Ink</dt>
        <dd>{run.ink}</dd>
      </div>
      <div>
        <dt>Satchel</dt>
        <dd>
          {run.satchel.length}/{SATCHEL_LIMIT}
        </dd>
      </div>
      <div>
        <dt>Layer</dt>
        <dd>
          {layer}/{run.map.layers}
        </dd>
      </div>
      <div>
        <dt>Insight</dt>
        <dd>+{run.insightEarned}</dd>
      </div>
    </dl>
  );
}
