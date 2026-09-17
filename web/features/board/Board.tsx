'use client';

import { STATUS_NAMES, type BattleState, type Coord, type UnitForecast } from '@engine/api';
import type { KeyboardEvent, ReactNode } from 'react';
import styles from './board.module.css';

export const CELL = 44;

/**
 * - `certain` / `conditional`: a spell preview (solid / dashed lapis)
 * - `reach`: where the current action can go
 * - `danger`: an enemy intent will land here
 */
export type HighlightTone = 'certain' | 'conditional' | 'reach' | 'danger';

export interface Highlight {
  readonly at: Coord;
  readonly tone: HighlightTone;
}

interface BoardProps {
  readonly battle: BattleState;
  readonly cursor: Coord;
  readonly label: string;
  readonly onHover: (c: Coord) => void;
  readonly onSelect: (c: Coord) => void;
  readonly onKey: (event: KeyboardEvent<SVGSVGElement>) => void;
  readonly highlights?: readonly Highlight[];
  readonly forecasts?: readonly UnitForecast[];
  /** Whether clicking a tile does something; only changes the cursor style. */
  readonly active?: boolean;
  /** Extra SVG drawn over the units: intents, paths, fixtures. */
  readonly children?: ReactNode;
}

const GROUND_FILL: Readonly<Record<string, string>> = {
  puddle: 'var(--src-water)',
  ice: 'var(--src-frost)',
  flames: 'var(--src-fire)',
  charged: 'var(--src-lightning)',
  rubble: 'var(--src-stone)',
  oil: '#3b3326',
  ink: '#22262f',
  grate: 'var(--ink-faint)',
  curtain: 'var(--rubric)',
};

const TONE_STYLE: Readonly<Record<HighlightTone, { color: string; fill: number; dash?: string; inset: number }>> = {
  certain: { color: 'var(--lapis)', fill: 0.18, inset: 1 },
  conditional: { color: 'var(--lapis)', fill: 0.06, dash: '4 3', inset: 1 },
  reach: { color: 'var(--ok)', fill: 0.1, dash: '2 3', inset: 5 },
  danger: { color: 'var(--rubric)', fill: 0.14, dash: '6 3', inset: 3 },
};

/** Arrow-key cursor movement shared by every board. Returns the new cursor, or null for other keys. */
export function moveCursor(event: KeyboardEvent, cursor: Coord, battle: BattleState): Coord | null {
  const moves: Record<string, Coord> = { ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 } };
  const move = moves[event.key];
  if (!move) return null;
  return {
    x: Math.max(0, Math.min(battle.board.width - 1, cursor.x + move.x)),
    y: Math.max(0, Math.min(battle.board.height - 1, cursor.y + move.y)),
  };
}

export function Board({ battle, cursor, label, onHover, onSelect, onKey, highlights = [], forecasts = [], active = true, children }: BoardProps) {
  const { board } = battle;

  return (
    <svg
      className={styles.board}
      viewBox={`0 0 ${board.width * CELL} ${board.height * CELL}`}
      role="application"
      aria-label={label}
      tabIndex={0}
      onKeyDown={onKey}
      data-active={active || undefined}
    >
      <defs>
        <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="var(--ink-soft)" strokeWidth="2" opacity="0.5" />
        </pattern>
        <pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="1.5" fill="var(--ink)" opacity="0.35" />
        </pattern>
      </defs>

      {board.tiles.map((tile, i) => {
        const x = i % board.width;
        const y = Math.floor(i / board.width);
        const solid = tile.kind === 'wall' || tile.kind === 'crate' || tile.kind === 'shelf';
        const fill = solid ? 'var(--ink-soft)' : tile.kind === 'fixture' || tile.elevation > 0 ? 'var(--surface-sunk)' : 'var(--surface)';
        return (
          <g key={i} transform={`translate(${x * CELL} ${y * CELL})`} onMouseEnter={() => onHover({ x, y })} onClick={() => onSelect({ x, y })} className={styles.tile}>
            <rect width={CELL} height={CELL} fill={fill} stroke="var(--rule)" />
            {tile.kind === 'shelf' && <rect x={6} y={6} width={CELL - 12} height={CELL - 12} fill="none" stroke="var(--surface)" strokeDasharray="2 2" />}
            {tile.ground && <rect x={3} y={3} width={CELL - 6} height={CELL - 6} fill={GROUND_FILL[tile.ground.kind] ?? 'var(--rule)'} opacity={0.35} />}
            {tile.ground && <rect x={3} y={3} width={CELL - 6} height={CELL - 6} fill="url(#dots)" />}
            {tile.structure && <rect x={4} y={4} width={CELL - 8} height={CELL - 8} fill={`var(--src-${tile.structure.source})`} stroke="var(--ink)" />}
            {tile.air && <rect width={CELL} height={CELL / 2} fill="url(#hatch)" />}
            {tile.elevation > 0 && !solid && (
              <text x={CELL - 3} y={CELL - 4} textAnchor="end" fontSize="8" fill="var(--ink-faint)" fontFamily="var(--mono)">
                ▲{tile.elevation}
              </text>
            )}
          </g>
        );
      })}

      {battle.persistents.map((p) => {
        if (p.kind === 'trap') {
          return <circle key={p.id} cx={p.x * CELL + CELL / 2} cy={p.y * CELL + CELL / 2} r={9} fill="none" stroke="var(--rubric)" strokeDasharray="3 3" strokeWidth={2} />;
        }
        if (p.kind === 'zone') {
          return p.tiles.map((t, j) => <rect key={`${p.id}-${j}`} x={t.x * CELL + 2} y={t.y * CELL + 2} width={CELL - 4} height={CELL - 4} fill="none" stroke="var(--amber)" strokeWidth={1.5} />);
        }
        return null;
      })}

      {highlights.map((h, i) => {
        const tone = TONE_STYLE[h.tone];
        return (
          <rect
            key={`h${i}`}
            x={h.at.x * CELL + tone.inset}
            y={h.at.y * CELL + tone.inset}
            width={CELL - tone.inset * 2}
            height={CELL - tone.inset * 2}
            fill={tone.color}
            fillOpacity={tone.fill}
            stroke={tone.color}
            strokeWidth={2}
            strokeDasharray={tone.dash}
            pointerEvents="none"
            data-tone={h.tone}
          />
        );
      })}

      {battle.units
        .filter((u) => u.alive)
        .map((u) => {
          const forecast = forecasts.find((f) => f.unit === u.id);
          const cx = u.x * CELL + CELL / 2;
          const cy = u.y * CELL + CELL / 2;
          return (
            <g key={u.id} pointerEvents="none">
              <circle cx={cx} cy={cy} r={14} fill={u.team === 'player' ? 'var(--lapis)' : 'var(--ink)'} />
              {u.facing && <line x1={cx} y1={cy} x2={cx + u.facing.dx * 16} y2={cy + u.facing.dy * 16} stroke="var(--amber)" strokeWidth={3} strokeLinecap="round" />}
              <text x={cx} y={cy + 5} textAnchor="middle" fontSize="14" fill="var(--surface)" fontFamily="var(--mono)">
                {u.glyph}
              </text>
              <rect x={u.x * CELL + 6} y={u.y * CELL + CELL - 6} width={CELL - 12} height={3} fill="var(--rule-strong)" />
              <rect x={u.x * CELL + 6} y={u.y * CELL + CELL - 6} width={((CELL - 12) * u.hp) / u.maxHp} height={3} fill="var(--ok)" />
              {Object.keys(u.statuses).length > 0 && (
                <text x={u.x * CELL + 3} y={u.y * CELL + 10} fontSize="8" fill="var(--ink)" fontFamily="var(--sans)">
                  {Object.keys(u.statuses)
                    .map((s) => STATUS_NAMES[s as keyof typeof STATUS_NAMES].slice(0, 3))
                    .join(' ')}
                </text>
              )}
              {forecast && forecast.damage > 0 && (
                <text x={u.x * CELL + CELL - 3} y={u.y * CELL + 11} textAnchor="end" fontSize="11" fontWeight="600" fill={forecast.friendly ? 'var(--rubric)' : 'var(--lapis)'}>
                  −{forecast.damage}
                </text>
              )}
            </g>
          );
        })}

      {children}

      <rect x={cursor.x * CELL + 1} y={cursor.y * CELL + 1} width={CELL - 2} height={CELL - 2} fill="none" stroke="var(--ink)" strokeWidth={2.5} pointerEvents="none" />
    </svg>
  );
}
