'use client';

import { useDraggable } from '@dnd-kit/core';
import type { Glyph } from '@engine/api';
import { glyphInfo, glyphKey, signed, sourceColor } from '@/lib/glyphs';
import styles from './scriptorium.module.css';

interface ChipProps {
  readonly glyph: Glyph;
  readonly armed?: boolean;
  readonly dimmed?: boolean;
  readonly onActivate?: () => void;
  /** Drag source id prefix, so the same glyph can be dragged from satchel or a slot. */
  readonly dragFrom?: string;
  readonly compact?: boolean;
  /** How many of this glyph are left to place, in an expedition. */
  readonly count?: number;
}

/** Stripe colour: Sources wear their own colour; other families share the ink accent. */
function stripe(glyph: Glyph): string {
  return glyph.family === 'source' ? sourceColor(glyph.id) : 'var(--lapis)';
}

export function GlyphChip({ glyph, armed = false, dimmed = false, onActivate, dragFrom = 'satchel', compact = false, count }: ChipProps) {
  const info = glyphInfo(glyph);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `${dragFrom}|${glyphKey(glyph)}`,
    data: { glyph },
  });

  const cost = `${signed(info.mana)} mana, ${signed(info.instability)} instability`;

  return (
    <button
      {...listeners}
      {...attributes}
      ref={setNodeRef}
      type="button"
      className={styles.chip}
      data-family={glyph.family}
      data-armed={armed || undefined}
      data-dimmed={dimmed || undefined}
      data-dragging={isDragging || undefined}
      data-sealed={!info.simulated || undefined}
      style={{ ['--stripe' as string]: stripe(glyph) }}
      aria-pressed={onActivate ? armed : undefined}
      aria-label={`${info.name}, ${cost}${count === undefined ? '' : `, ${count} left`}${info.simulated ? '' : ', sealed in this build'}`}
      title={`${info.name}: ${info.summary} (${cost})${info.simulated ? '' : ' — sealed in this build'}`}
      onClick={onActivate}
      // dnd-kit's attributes describe a generic draggable; the element is already a button.
      role={undefined}
      tabIndex={0}
    >
      <span className={styles.chipName}>{info.name}</span>
      {!compact && (
        <span className={styles.chipCost} aria-hidden="true">
          {signed(info.mana)}
          <span className={styles.unit}>m</span> {signed(info.instability)}
          <span className={styles.unit}>i</span>
        </span>
      )}
      {count !== undefined && (
        <span className={styles.count} aria-hidden="true">
          ×{count}
        </span>
      )}
      {!info.simulated && (
        <span className={styles.sealed} aria-hidden="true">
          sealed
        </span>
      )}
    </button>
  );
}
