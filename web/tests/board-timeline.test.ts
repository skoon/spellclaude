import { SLICE_SPELLS, beginReadingRoom, encounterAct, type BattleState, type TacticsEvent } from '@engine/api';
import { describe, expect, it } from 'vitest';
import { buildScene } from '@/features/board/scene';
import { PACE, buildTimeline, frameAt, type Beat, type Timeline } from '@/features/board/timeline';

const start = () => beginReadingRoom(SLICE_SPELLS).state;
const before = (): BattleState => start().battle;
const MOTION = { reducedMotion: false };
const STILL = { reducedMotion: true };

// The Apostate (1) at (3,5) casts at the Inkling (6) at (3,8), which dies.
const BOLT: TacticsEvent[] = [
  { kind: 'cast.begun', caster: 1, slot: 's0', target: { x: 3, y: 8 }, cause: 10 },
  { kind: 'clause.begun', cause: 10, path: [], generation: 0, source: 'fire', form: 'projectile' },
  { kind: 'footprint', cause: 10, path: [], tiles: [{ x: 3, y: 6 }, { x: 3, y: 7 }, { x: 3, y: 8 }] },
  { kind: 'damage', cause: 10, source: 'fire', unit: 6, amount: 7, base: 7, notes: [] },
  { kind: 'status.applied', unit: 6, status: 'burning', stacks: 1 },
  { kind: 'terrain.created', at: { x: 3, y: 8 }, layer: 'ground', terrain: 'flames' },
  { kind: 'died', unit: 6, cause: 10 },
];

const beatsOf = <K extends Beat['kind']>(timeline: Timeline, kind: K) => timeline.beats.filter((b): b is Extract<Beat, { kind: K }> => b.kind === kind);

describe('buildTimeline', () => {
  it('plays a cast in resolution order: gather, flight, impact', () => {
    const timeline = buildTimeline(BOLT, before(), MOTION);
    const [cast] = beatsOf(timeline, 'cast');
    const [travel] = beatsOf(timeline, 'travel');
    const [impact] = beatsOf(timeline, 'impact');

    expect(cast).toMatchObject({ start: 0, duration: PACE.cast, at: { x: 3, y: 5 } });
    expect(travel).toMatchObject({ start: PACE.cast, from: { x: 3, y: 5 }, to: { x: 3, y: 8 }, source: 'fire' });
    expect(travel!.duration).toBe(Math.max(PACE.minTravel, PACE.perTile * 3));
    expect(impact).toMatchObject({ start: travel!.start + travel!.duration, tiles: [{ x: 3, y: 6 }, { x: 3, y: 7 }, { x: 3, y: 8 }], source: 'fire' });
  });

  it('starts damage, status, terrain and death marks with the impact, not after it', () => {
    const timeline = buildTimeline(BOLT, before(), MOTION);
    const [impact] = beatsOf(timeline, 'impact');
    const popups = beatsOf(timeline, 'popup');

    expect(popups.map((p) => [p.text, p.tone])).toEqual([
      ['−7', 'damage'],
      ['Burning', 'status'],
    ]);
    expect(popups.map((p) => p.at)).toEqual([{ x: 3, y: 8 }, { x: 3, y: 8 }]);
    // A second mark on the same unit waits a little, so each can be read.
    expect(popups.map((p) => p.start - impact!.start)).toEqual([0, 120]);
    expect(beatsOf(timeline, 'pulse')[0]).toMatchObject({ start: impact!.start, at: { x: 3, y: 8 } });
    expect(beatsOf(timeline, 'death')[0]).toMatchObject({ unit: 6, at: { x: 3, y: 8 }, start: impact!.start + PACE.impact / 2 });
  });

  it('lasts until its last beat ends, including the parallel ones', () => {
    const timeline = buildTimeline(BOLT, before(), MOTION);
    const end = Math.max(...timeline.beats.map((b) => b.start + b.duration));
    expect(timeline.duration).toBe(end);
    expect(timeline.motion).toBe(true);
  });

  it('draws the flight to the far end of a footprint that spreads', () => {
    const events: TacticsEvent[] = [
      BOLT[0]!,
      BOLT[1]!,
      { kind: 'footprint', cause: 10, path: [], tiles: [{ x: 4, y: 5 }, { x: 8, y: 5 }, { x: 6, y: 5 }] },
    ];
    const [travel] = beatsOf(buildTimeline(events, before(), MOTION), 'travel');
    expect(travel).toMatchObject({ to: { x: 8, y: 5 }, duration: PACE.perTile * 5 });
  });

  it('sends linked clauses out from their parent without a new flight', () => {
    const events: TacticsEvent[] = [...BOLT.slice(0, 3), { kind: 'footprint', cause: 10, path: [0], tiles: [{ x: 3, y: 8 }, { x: 4, y: 8 }] }];
    const timeline = buildTimeline(events, before(), MOTION);
    expect(beatsOf(timeline, 'travel')).toHaveLength(1);
    const impacts = beatsOf(timeline, 'impact');
    expect(impacts).toHaveLength(2);
    expect(impacts[1]!.start).toBe(impacts[0]!.start + PACE.impact);
  });

  it('slides each step of a stride in turn, and moved units carry their marks with them', () => {
    const events: TacticsEvent[] = [
      { kind: 'moved', unit: 1, from: { x: 3, y: 5 }, to: { x: 3, y: 4 }, cause: 'stride' },
      { kind: 'moved', unit: 1, from: { x: 3, y: 4 }, to: { x: 4, y: 4 }, cause: 'stride' },
      { kind: 'damage', cause: null, source: null, unit: 1, amount: 2, base: 2, notes: [] },
    ];
    const timeline = buildTimeline(events, before(), MOTION);
    const moves = beatsOf(timeline, 'move');
    expect(moves.map((m) => [m.start, m.duration])).toEqual([
      [0, PACE.perStep],
      [PACE.perStep, PACE.perStep],
    ]);
    expect(beatsOf(timeline, 'popup')[0]!.at).toEqual({ x: 4, y: 4 });
  });

  it('spaces enemy intents apart and gives each a fresh stagger', () => {
    const strike = (unit: number, target: number): TacticsEvent[] => [
      { kind: 'struck', unit, target, at: { x: 3, y: 5 }, damage: 2 },
      { kind: 'damage', cause: null, source: null, unit: target, amount: 2, base: 2, notes: [] },
    ];
    const executed = { kind: 'intent.executed', intent: start().intents[3]!, outcome: 'resolved' } as TacticsEvent;
    const timeline = buildTimeline([...strike(5, 1), executed, ...strike(6, 1), executed], before(), MOTION);
    const impacts = beatsOf(timeline, 'impact');
    expect(impacts[1]!.start).toBe(PACE.impact + PACE.beat);
    const popups = beatsOf(timeline, 'popup');
    expect(popups.map((p) => p.start)).toEqual(impacts.map((i) => i.start));
  });

  it('under reduced motion keeps only the marks that stand still, all at once', () => {
    const timeline = buildTimeline(BOLT, before(), STILL);
    expect(timeline.motion).toBe(false);
    expect(new Set(timeline.beats.map((b) => b.kind))).toEqual(new Set(['impact', 'popup', 'pulse']));
    expect(timeline.beats.every((b) => b.start === 0 && b.duration === PACE.still)).toBe(true);
    expect(timeline.duration).toBe(PACE.still);
  });

  it('is empty when nothing visible happened', () => {
    const events: TacticsEvent[] = [{ kind: 'phase', phase: 'enemy', round: 1 }];
    expect(buildTimeline(events, before(), MOTION)).toEqual({ beats: [], duration: 0, motion: true });
    expect(buildTimeline(events, before(), STILL).duration).toBe(0);
  });

  it('builds from the real resolver: Ember Bolt on an Inkling', () => {
    const state = start();
    const step = encounterAct(state, { kind: 'cast', slot: 's0', target: { x: 3, y: 8 } });
    expect(step.rejection).toBeNull();
    const timeline = buildTimeline(step.events, state.battle, MOTION);
    const kinds = timeline.beats.map((b) => b.kind);
    expect(kinds.slice(0, 3)).toEqual(['cast', 'travel', 'impact']);
    expect(beatsOf(timeline, 'popup').some((p) => p.tone === 'damage' && p.at.x === 3 && p.at.y === 8)).toBe(true);
    expect(beatsOf(timeline, 'death').map((d) => d.unit)).toEqual([6]);
  });
});

describe('frameAt', () => {
  const fallen = () => buildScene(before(), { cursor: { x: 0, y: 0 } }).units.filter((u) => u.id === 6);

  it('slides a moving unit between tiles and lets go when it arrives', () => {
    const events: TacticsEvent[] = [
      { kind: 'moved', unit: 1, from: { x: 3, y: 5 }, to: { x: 3, y: 4 }, cause: 'stride' },
      { kind: 'moved', unit: 1, from: { x: 3, y: 4 }, to: { x: 4, y: 4 }, cause: 'stride' },
    ];
    const timeline = buildTimeline(events, before(), MOTION);
    expect(frameAt(timeline, 0, []).positions.get(1)).toEqual({ x: 3, y: 5 });
    expect(frameAt(timeline, PACE.perStep / 2, []).positions.get(1)).toEqual({ x: 3, y: 4.5 });
    expect(frameAt(timeline, PACE.perStep * 1.5, []).positions.get(1)).toEqual({ x: 3.5, y: 4 });
    expect(frameAt(timeline, PACE.perStep * 2, []).positions.has(1)).toBe(false);
  });

  it('keeps the dead on the board until their death beat fades them out', () => {
    const timeline = buildTimeline(BOLT, before(), MOTION);
    const [death] = beatsOf(timeline, 'death');
    const ghostAt = (t: number) => frameAt(timeline, t, fallen()).ghosts;

    expect(ghostAt(0)).toEqual([{ unit: expect.objectContaining({ id: 6, x: 3, y: 8 }), alpha: 1 }]);
    expect(ghostAt(death!.start + death!.duration / 2)[0]!.alpha).toBeCloseTo(0.5);
    expect(ghostAt(death!.start + death!.duration)).toEqual([]);
  });

  it('draws only the beats under way, with how far along each is', () => {
    const timeline = buildTimeline(BOLT, before(), MOTION);
    const [travel] = beatsOf(timeline, 'travel');

    expect(frameAt(timeline, 0, []).marks).toEqual([{ kind: 'cast', at: { x: 3, y: 5 }, progress: 0 }]);
    const mid = frameAt(timeline, travel!.start + travel!.duration / 2, []).marks;
    expect(mid).toEqual([{ kind: 'travel', from: { x: 3, y: 5 }, to: { x: 3, y: 8 }, progress: 0.5, source: 'fire' }]);
    expect(frameAt(timeline, timeline.duration, []).marks).toEqual([]);
  });

  it('holds reduced-motion marks still: no slides, no ghosts, no progress', () => {
    const timeline = buildTimeline(BOLT, before(), STILL);
    const frame = frameAt(timeline, PACE.still / 2, fallen());
    expect(frame.motion).toBe(false);
    expect(frame.positions.size).toBe(0);
    expect(frame.ghosts).toEqual([]);
    expect(frame.marks.map((m) => m.kind).sort()).toEqual(['impact', 'popup', 'popup', 'pulse']);
    expect(frame.marks.every((m) => m.progress === 0)).toBe(true);
  });

  it('flashes the unit at the moment it is hit, and shakes the board only for a hit of 8 or more', () => {
    const at = (events: TacticsEvent[], when: (popup: Extract<Beat, { kind: 'popup' }>) => number) => {
      const timeline = buildTimeline(events, before(), MOTION);
      const popup = beatsOf(timeline, 'popup').find((b) => b.tone === 'damage')!;
      return frameAt(timeline, when(popup), []);
    };
    const hit = at(BOLT, (p) => p.start);
    expect(hit.hits.get(6)).toBe(1);
    expect(hit.shake).toBe(0);
    expect(at(BOLT, (p) => p.start + p.duration * 0.5).hits.size).toBe(0);

    const big = BOLT.map((e) => (e.kind === 'damage' ? { ...e, amount: 9 } : e));
    expect(at(big, (p) => p.start).shake).toBeGreaterThan(0);
    const still = frameAt(buildTimeline(big, before(), STILL), 0, []);
    expect(still.hits.size).toBe(0);
    expect(still.shake).toBe(0);
  });
});

