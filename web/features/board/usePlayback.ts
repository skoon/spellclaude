'use client';

import type { BattleState, TacticsEvent } from '@engine/api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildScene, type SceneUnit } from './scene';
import { buildTimeline, frameAt, type Frame } from './timeline';

export const FAST = 3;

export interface Playback {
  /** The frame to draw now, or `null` when nothing is playing. */
  readonly frame: Frame | null;
  readonly playing: boolean;
  readonly fast: boolean;
  /** Animate one action: its events, the battle before them, and after. */
  readonly play: (events: readonly TacticsEvent[], before: BattleState, after: BattleState) => void;
  /** Jump to the end — any input does this first, so the board is never a hostage. */
  readonly finish: () => void;
  readonly setFast: (fast: boolean) => void;
}

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Plays timelines against the clock. Under reduced motion nothing moves: the
 * marks are drawn once, held still, and cleared after a moment.
 */
export function usePlayback(): Playback {
  const [frame, setFrame] = useState<Frame | null>(null);
  const [fast, setFast] = useState(false);
  const speed = useRef(1);
  const handle = useRef<{ kind: 'raf' | 'timeout'; id: number } | null>(null);

  speed.current = fast ? FAST : 1;

  const stop = useCallback(() => {
    if (handle.current?.kind === 'raf') cancelAnimationFrame(handle.current.id);
    if (handle.current?.kind === 'timeout') clearTimeout(handle.current.id);
    handle.current = null;
  }, []);

  const finish = useCallback(() => {
    stop();
    setFrame(null);
  }, [stop]);

  const play = useCallback(
    (events: readonly TacticsEvent[], before: BattleState, after: BattleState) => {
      stop();
      const timeline = buildTimeline(events, before, { reducedMotion: prefersReducedMotion() });
      if (timeline.duration === 0) {
        setFrame(null);
        return;
      }
      const alive = new Set(after.units.filter((u) => u.alive).map((u) => u.id));
      const fallen: SceneUnit[] = buildScene(before, { cursor: { x: 0, y: 0 } }).units.filter((u) => !alive.has(u.id));

      if (!timeline.motion) {
        setFrame(frameAt(timeline, 0, fallen));
        handle.current = { kind: 'timeout', id: window.setTimeout(() => setFrame(null), timeline.duration) };
        return;
      }
      let elapsed = 0;
      let last = performance.now();
      const tick = (now: number) => {
        elapsed += (now - last) * speed.current;
        last = now;
        if (elapsed >= timeline.duration) {
          handle.current = null;
          setFrame(null);
          return;
        }
        setFrame(frameAt(timeline, elapsed, fallen));
        handle.current = { kind: 'raf', id: requestAnimationFrame(tick) };
      };
      setFrame(frameAt(timeline, 0, fallen));
      handle.current = { kind: 'raf', id: requestAnimationFrame(tick) };
    },
    [stop],
  );

  useEffect(() => stop, [stop]);

  return { frame, playing: frame !== null, fast, play, finish, setFast };
}
