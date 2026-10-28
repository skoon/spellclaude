import { SLICE_SPELLS, beginReadingRoom, type BattleState, type TacticsEvent } from '@engine/api';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAST, usePlayback } from '@/features/board/usePlayback';
import { PACE, buildTimeline } from '@/features/board/timeline';

const BOLT: TacticsEvent[] = [
  { kind: 'cast.begun', caster: 1, slot: 's0', target: { x: 3, y: 8 }, cause: 10 },
  { kind: 'clause.begun', cause: 10, path: [], generation: 0, source: 'fire', form: 'projectile' },
  { kind: 'footprint', cause: 10, path: [], tiles: [{ x: 3, y: 6 }, { x: 3, y: 7 }, { x: 3, y: 8 }] },
  { kind: 'damage', cause: 10, source: 'fire', unit: 6, amount: 7, base: 7, notes: [] },
  { kind: 'died', unit: 6, cause: 10 },
];

function battles(): { before: BattleState; after: BattleState } {
  const before = beginReadingRoom(SLICE_SPELLS).state.battle;
  const after = structuredClone(before);
  after.units.find((u) => u.id === 6)!.alive = false;
  return { before, after };
}

const saved = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, media: window.matchMedia };
const reducedMotion = (reduce: boolean) => {
  window.matchMedia = (query: string) => ({ ...saved.media(query), matches: reduce && query.includes('prefers-reduced-motion') });
};

describe('usePlayback, in motion', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let nextId = 0;
  // Run the one pending animation frame at a given clock time.
  const tick = (now: number) =>
    act(() => {
      const [id, callback] = [...frames][0]!;
      frames.delete(id);
      callback(now);
    });

  beforeEach(() => {
    frames.clear();
    reducedMotion(false);
    vi.spyOn(performance, 'now').mockReturnValue(0);
    globalThis.requestAnimationFrame = (callback) => (frames.set(++nextId, callback), nextId);
    globalThis.cancelAnimationFrame = (id) => void frames.delete(id);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.requestAnimationFrame = saved.raf;
    globalThis.cancelAnimationFrame = saved.caf;
    window.matchMedia = saved.media;
  });

  it('plays the timeline against the clock and clears when it ends', () => {
    const { before, after } = battles();
    const duration = buildTimeline(BOLT, before, { reducedMotion: false }).duration;
    const { result } = renderHook(() => usePlayback());
    expect(result.current).toMatchObject({ frame: null, playing: false });

    act(() => result.current.play(BOLT, before, after));
    expect(result.current.playing).toBe(true);
    expect(result.current.frame!.marks).toEqual([{ kind: 'cast', at: { x: 3, y: 5 }, progress: 0 }]);
    expect(result.current.frame!.ghosts.map((g) => g.unit.id)).toEqual([6]);

    tick(PACE.cast + 1);
    expect(result.current.frame!.marks.map((m) => m.kind)).toEqual(['travel']);

    tick(duration);
    expect(result.current).toMatchObject({ frame: null, playing: false });
    expect(frames.size).toBe(0);
  });

  it('runs the clock faster when asked', () => {
    const { before, after } = battles();
    const { result } = renderHook(() => usePlayback());
    act(() => result.current.setFast(true));
    expect(result.current.fast).toBe(true);

    act(() => result.current.play(BOLT, before, after));
    tick((PACE.cast + 1) / FAST);
    expect(result.current.frame!.marks.map((m) => m.kind)).toEqual(['travel']);
  });

  it('jumps to the end on finish, cancelling the next frame', () => {
    const { before, after } = battles();
    const { result } = renderHook(() => usePlayback());
    act(() => result.current.play(BOLT, before, after));
    act(() => result.current.finish());
    expect(result.current.frame).toBeNull();
    expect(frames.size).toBe(0);
  });

  it('replaces a playing animation with the next one', () => {
    const { before, after } = battles();
    const { result } = renderHook(() => usePlayback());
    act(() => result.current.play(BOLT, before, after));
    act(() => result.current.play(BOLT, before, after));
    expect(frames.size).toBe(1);
  });

  it('shows nothing for actions with nothing to see', () => {
    const { before } = battles();
    const { result } = renderHook(() => usePlayback());
    act(() => result.current.play([{ kind: 'phase', phase: 'enemy', round: 1 }], before, before));
    expect(result.current.frame).toBeNull();
    expect(frames.size).toBe(0);
  });

  it('stops when the board goes away', () => {
    const { before, after } = battles();
    const { result, unmount } = renderHook(() => usePlayback());
    act(() => result.current.play(BOLT, before, after));
    unmount();
    expect(frames.size).toBe(0);
  });
});

describe('usePlayback, under reduced motion', () => {
  beforeEach(() => {
    reducedMotion(true);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = saved.media;
  });

  it('holds the marks still for a moment, then clears them', () => {
    const { before, after } = battles();
    const { result } = renderHook(() => usePlayback());
    act(() => result.current.play(BOLT, before, after));
    expect(result.current.frame).toMatchObject({ motion: false, ghosts: [] });
    expect(result.current.frame!.marks.map((m) => m.kind).sort()).toEqual(['impact', 'popup']);

    act(() => vi.advanceTimersByTime(PACE.still - 1));
    expect(result.current.playing).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.playing).toBe(false);
  });

  it('clears at once on finish', () => {
    const { before, after } = battles();
    const { result } = renderHook(() => usePlayback());
    act(() => result.current.play(BOLT, before, after));
    act(() => result.current.finish());
    expect(result.current.frame).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
