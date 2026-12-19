'use client';

import type { BattleState, Coord, Fixture, Intent, UnitForecast } from '@engine/api';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import styles from './board.module.css';
import { readPaint, type Paint } from './paint';
import { renderScene } from './render';
import { buildScene, type Highlight } from './scene';
import { chosenSet, loadSprites, SPRITE_SETS, type Sprites } from './sprites';
import { makeTextures, type Textures } from './textures';
import type { Frame } from './timeline';

export type { Highlight, HighlightTone } from './scene';

interface BoardProps {
  readonly battle: BattleState;
  readonly cursor: Coord;
  readonly label: string;
  readonly onHover: (c: Coord) => void;
  readonly onSelect: (c: Coord) => void;
  readonly onKey: (event: KeyboardEvent<HTMLDivElement>) => void;
  readonly highlights?: readonly Highlight[];
  readonly forecasts?: readonly UnitForecast[];
  /** Whether clicking a tile does something; only changes the pointer. */
  readonly active?: boolean;
  readonly intents?: readonly Intent[];
  readonly fixtures?: readonly Fixture[];
  readonly path?: readonly Coord[] | null;
  /** Tactical View: flat icons, numbers and intent arrows. */
  readonly tactical?: boolean;
  /** The moment of an animation to draw over the board, if one is playing. */
  readonly frame?: Frame | null;
}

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

/** Ambient frames per second: enough for a breath and a flicker, cheap enough to leave running. */
const AMBIENT_FPS = 15;

/**
 * The clock behind idle motion, in seconds, or null when the board should be
 * still: in Tactical View, under reduced motion. Animation frames stop on
 * their own while the tab is hidden.
 */
function useAmbientClock(enabled: boolean): number | null {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSeconds(null);
      return;
    }
    let id = 0;
    let last = -Infinity;
    const tick = (now: number) => {
      if (now - last >= 1000 / AMBIENT_FPS) {
        last = now;
        setSeconds(now / 1000);
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [enabled]);
  return seconds;
}

/**
 * The board: a canvas for the eye, and underneath it a DOM mirror for
 * everything else (GAME_DESIGN.md §5.2, implementation plan §M6.1).
 *
 * The container is the focusable `application` the keyboard drives, and its
 * label says what is under the cursor. A transparent grid of tile cells lies
 * over the canvas: it takes hover and clicks, so pointer input needs no
 * canvas maths, and each cell carries its highlight for anyone reading the DOM.
 */
export function Board(props: BoardProps) {
  const { battle, cursor, label, onHover, onSelect, onKey, active = true, frame = null } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [paint, setPaint] = useState<Paint | null>(null);
  const [sprites, setSprites] = useState<Sprites | undefined>(undefined);
  const [smooth, setSmooth] = useState(false);
  const textures = useRef<{ paint: Paint; textures: Textures } | null>(null);
  const ambient = useAmbientClock(!props.tactical);

  const scene = useMemo(
    () =>
      buildScene(battle, {
        cursor,
        highlights: props.highlights,
        forecasts: props.forecasts,
        intents: props.intents,
        fixtures: props.fixtures,
        path: props.path,
        tactical: props.tactical,
      }),
    [battle, cursor, props.highlights, props.forecasts, props.intents, props.fixtures, props.path, props.tactical],
  );

  // Size with the layout, not the window: the board lives in panels of any width.
  useEffect(() => {
    const element = wrap.current!;
    const observer = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Colours come from the design tokens; re-read them when the theme changes.
  useEffect(() => {
    const read = () => setPaint(readPaint(wrap.current!));
    read();
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', read);
    return () => scheme.removeEventListener('change', read);
  }, []);

  useEffect(() => {
    let live = true;
    const set = chosenSet(window.location.search);
    setSmooth(SPRITE_SETS[set]!.smooth);
    void loadSprites(set).then((loaded) => live && setSprites(loaded));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (width === 0 || !paint) return;
    const element = canvas.current!;
    const ctx = element.getContext('2d');
    if (!ctx) throw new Error('The board needs a 2D canvas context');
    const ratio = window.devicePixelRatio || 1;
    const cell = width / scene.width;
    element.width = Math.round(width * ratio);
    element.height = Math.round(cell * scene.height * ratio);
    if (textures.current?.paint !== paint) {
      textures.current = {
        paint,
        textures: makeTextures(ctx, paint, (size) => Object.assign(document.createElement('canvas'), { width: size, height: size })),
      };
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    renderScene(ctx, { scene, cell, paint, textures: textures.current.textures, sprites, smooth, frame, ambient });
  }, [scene, width, paint, sprites, smooth, frame, ambient]);

  const tones = useMemo(() => new Map(scene.highlights.map((h) => [`${h.at.x},${h.at.y}`, h.tone])), [scene.highlights]);

  return (
    <div
      ref={wrap}
      className={styles.board}
      style={{ aspectRatio: `${scene.width} / ${scene.height}` }}
      role="application"
      aria-label={label}
      tabIndex={0}
      onKeyDown={onKey}
      data-active={active || undefined}
    >
      <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />
      <div className={styles.cells} style={{ gridTemplateColumns: `repeat(${scene.width}, 1fr)` }} aria-hidden="true">
        {scene.tiles.map((t) => (
          <div
            key={`${t.x},${t.y}`}
            data-x={t.x}
            data-y={t.y}
            data-tone={tones.get(`${t.x},${t.y}`)}
            onMouseEnter={() => onHover({ x: t.x, y: t.y })}
            onClick={() => onSelect({ x: t.x, y: t.y })}
          />
        ))}
      </div>
    </div>
  );
}
