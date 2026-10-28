import type { BattleState } from '@engine/api';
import { TERRAIN_NAMES, SOURCES } from '@engine/api';
import { useId, type ReactNode } from 'react';
import styles from './board.module.css';
import { airPattern, groundPattern, groundToken, sourcePattern, type PatternId } from './motifs';

/**
 * Every terrain and Source is drawn with a pattern as well as a colour
 * (GAME_DESIGN.md §5.2), so the board reads without colour: ripples are
 * water, crosshatch is ice, triangles are fire, zigzags are lightning.
 */

/** A per-SVG prefix: pattern ids are document-wide, and several boards can be on the page. */
export function usePatternPrefix(): string {
  return `p${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

const ink = { stroke: 'var(--ink)', strokeWidth: 1.2, fill: 'none', opacity: 0.55 } as const;

const PATTERNS: Readonly<Record<PatternId, { readonly size: number; readonly body: ReactNode; readonly rotate?: number }>> = {
  ripple: { size: 12, body: <circle cx="6" cy="6" r="3.5" {...ink} /> },
  crosshatch: { size: 8, body: <path d="M0 0 L8 8 M8 0 L0 8" {...ink} /> },
  triangles: { size: 10, body: <path d="M1 8 L5 2 L9 8 Z" {...ink} /> },
  zigzag: { size: 10, body: <path d="M0 7 L3 3 L6 7 L9 3" {...ink} /> },
  blocks: { size: 10, body: <rect x="1.5" y="1.5" width="7" height="7" {...ink} /> },
  sheen: { size: 10, body: <path d="M0 5 Q2.5 2 5 5 T10 5" {...ink} /> },
  dots: { size: 6, body: <circle cx="3" cy="3" r="1.4" fill="var(--ink)" opacity="0.55" /> },
  grid: { size: 8, body: <path d="M0 0 H8 M0 0 V8" {...ink} /> },
  bars: { size: 6, body: <path d="M3 0 V6" {...ink} strokeWidth={2} /> },
  hatch: { size: 6, body: <line x1="0" y1="0" x2="0" y2="6" stroke="var(--ink-soft)" strokeWidth="2" opacity="0.5" />, rotate: 45 },
  waves: { size: 12, body: <path d="M0 4 Q3 1 6 4 T12 4 M0 10 Q3 7 6 10 T12 10" {...ink} /> },
  chevrons: { size: 10, body: <path d="M2 2 L6 5 L2 8" {...ink} /> },
};

/** One pattern, addressable as `url(#<prefix>-<id>)`. */
export function Pattern({ prefix, id }: { prefix: string; id: PatternId }) {
  const { size, body, rotate } = PATTERNS[id];
  return (
    <pattern id={`${prefix}-${id}`} width={size} height={size} patternUnits="userSpaceOnUse" patternTransform={rotate ? `rotate(${rotate})` : undefined}>
      {body}
    </pattern>
  );
}

export function PatternDefs({ prefix }: { prefix: string }) {
  return (
    <defs>
      {(Object.keys(PATTERNS) as PatternId[]).map((id) => (
        <Pattern key={id} prefix={prefix} id={id} />
      ))}
    </defs>
  );
}

interface LegendEntry {
  readonly key: string;
  readonly label: string;
  readonly pattern: PatternId;
  readonly colour: string;
}

/** What is on this board right now, each with its swatch: the key to reading it without colour. */
export function TerrainLegend({ battle }: { battle: BattleState }) {
  const prefix = usePatternPrefix();
  const entries = new Map<string, LegendEntry>();
  for (const tile of battle.board.tiles) {
    if (tile.ground) {
      const k = tile.ground.kind;
      entries.set(`g:${k}`, { key: `g:${k}`, label: TERRAIN_NAMES[k], pattern: groundPattern(k), colour: `var(${groundToken(k)})` });
    }
    if (tile.air) {
      const k = tile.air.kind;
      entries.set(`a:${k}`, { key: `a:${k}`, label: `${TERRAIN_NAMES[k]} (in the air)`, pattern: airPattern(k), colour: 'transparent' });
    }
    if (tile.structure) {
      const s = tile.structure.source;
      entries.set(`s:${s}`, { key: `s:${s}`, label: `${SOURCES[s].name} wall`, pattern: sourcePattern(s), colour: `var(--src-${s})` });
    }
  }
  if (entries.size === 0) return null;
  return (
    <ul className={styles.legend} aria-label="Terrain on the board">
      <li className={styles.defs} aria-hidden="true">
        <svg width="0" height="0">
          <PatternDefs prefix={prefix} />
        </svg>
      </li>
      {[...entries.values()].map((e) => (
        <li key={e.key}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <rect width="18" height="18" fill={e.colour} opacity={0.35} />
            <rect width="18" height="18" fill={`url(#${prefix}-${e.pattern})`} stroke="var(--rule-strong)" />
          </svg>
          {e.label}
        </li>
      ))}
    </ul>
  );
}
