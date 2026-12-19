import { SLICE_SPELLS, beginReadingRoom, type EncounterState } from '@engine/api';
import { describe, expect, it } from 'vitest';
import type { Paint } from '@/features/board/paint';
import { LAYERS, healthPips, renderScene, type Layer, type TraceEvent } from '@/features/board/render';
import { buildScene, type Overlays, type Scene } from '@/features/board/scene';
import { makeTextures } from '@/features/board/textures';
import type { Frame } from '@/features/board/timeline';
import { recordingContext, type Call } from './canvas';

// Every colour is its own name, so a call's fill or stroke says which token it used.
const PAINT: Paint = {
  ground: 'ground',
  surface: 'surface',
  surfaceSunk: 'surfaceSunk',
  ink: 'ink',
  inkSoft: 'inkSoft',
  inkFaint: 'inkFaint',
  rule: 'rule',
  ruleStrong: 'ruleStrong',
  lapis: 'lapis',
  rubric: 'rubric',
  amber: 'amber',
  ok: 'ok',
  source: (id) => `src-${id}`,
  token: (name) => name,
};
const TEXTURES = makeTextures(recordingContext().ctx, PAINT, (size) => Object.assign(document.createElement('canvas'), { width: size, height: size }));
const CELL = 40;

const start = (): EncounterState => beginReadingRoom(SLICE_SPELLS).state;
const sceneOf = (state: EncounterState, overlays: Partial<Overlays> = {}): Scene => buildScene(state.battle, { cursor: { x: 0, y: 0 }, ...overlays });

function draw(scene: Scene, frame: Frame | null = null) {
  const { ctx, calls } = recordingContext();
  const trace: TraceEvent[] = [];
  const starts: { layer: Layer; at: number }[] = [];
  renderScene(ctx, {
    scene,
    cell: CELL,
    paint: PAINT,
    textures: TEXTURES,
    frame,
    trace: (event) => {
      trace.push(event);
      if ('layer' in event) starts.push({ layer: event.layer, at: calls.length });
    },
  });
  const inLayer = (layer: Layer): Call[] => {
    const i = starts.findIndex((s) => s.layer === layer);
    return calls.slice(starts[i]!.at, starts[i + 1]?.at ?? calls.length);
  };
  const patterns = trace.flatMap((e) => ('pattern' in e ? [`${e.pattern}@${e.at.x},${e.at.y}`] : []));
  const units = trace.flatMap((e) => ('unit' in e ? [e] : []));
  return { calls, trace, inLayer, patterns, units };
}

const texts = (calls: readonly Call[]) => calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
const frame = (partial: Partial<Frame>): Frame => ({ positions: new Map(), ghosts: [], marks: [], motion: true, hits: new Map(), shake: 0, ...partial });

describe('renderScene', () => {
  it('clears the board, then paints every layer in order, each in its own save/restore', () => {
    const state = start();
    const { calls, trace, inLayer } = draw(sceneOf(state));
    const { width, height } = state.battle.board;

    expect(calls[0]).toMatchObject({ name: 'clearRect', args: [0, 0, width * CELL, height * CELL] });
    expect(trace.flatMap((e) => ('layer' in e ? [e.layer] : []))).toEqual([...LAYERS]);
    for (const layer of LAYERS) {
      const own = inLayer(layer);
      expect(own[0]!.name).toBe('save');
      expect(own[own.length - 1]!.name).toBe('restore');
    }
  });

  it('draws each living unit once, and no ghosts without an animation', () => {
    const state = start();
    state.battle.units.find((u) => u.id === 6)!.alive = false;
    const { units } = draw(sceneOf(state));
    expect(units).toEqual([1, 2, 3, 4, 5, 7, 8].map((unit) => ({ unit, ghost: false })));
  });

  it('draws a dying unit as a fading ghost beneath the living, sinking into a blot of ink', () => {
    const state = start();
    const inkling = sceneOf(state).units.find((u) => u.id === 6)!;
    state.battle.units.find((u) => u.id === 6)!.alive = false;
    const { units, inLayer } = draw(sceneOf(state), frame({ ghosts: [{ unit: inkling, alpha: 0.4 }] }));

    expect(units[0]).toEqual({ unit: 6, ghost: true });
    expect(units.filter((u) => u.unit === 6)).toHaveLength(1);
    const fills = inLayer('units').filter((c) => c.name === 'fill');
    expect(fills[0]!.state.globalAlpha).toBeCloseTo(0.7); // the blot, spreading as the unit fades
    expect(fills[1]!.state.globalAlpha).toBe(0.4); // the unit itself
  });

  it('draws a unit where the animation has it, mid-slide', () => {
    const state = start();
    const { inLayer } = draw(sceneOf(state, { tactical: true }), frame({ positions: new Map([[1, { x: 3, y: 4.5 }]]) }));
    const glyph = inLayer('units').find((c) => c.name === 'fillText' && c.args[0] === '@');
    expect(glyph!.args.slice(1)).toEqual([3 * CELL + CELL / 2, 4.5 * CELL + CELL / 2 + 1]);
  });

  it('wears the vellum on floors and stone on walls, and drops both in Tactical View', () => {
    const state = start();
    const { width } = state.battle.board;
    const wall = state.battle.board.tiles.findIndex((t) => t.kind === 'wall');
    const wallAt = `${wall % width},${Math.floor(wall / width)}`;

    const painted = draw(sceneOf(state)).patterns;
    expect(painted).toContain('vellum@3,5');
    expect(painted).toContain(`stone@${wallAt}`);

    const tactical = draw(sceneOf(state, { tactical: true })).patterns;
    expect(tactical.some((p) => p.startsWith('vellum@') || p.startsWith('stone@'))).toBe(false);
  });

  it('tints and patterns terrain by its Source, in either view', () => {
    const state = start();
    const tile = (x: number, y: number) => state.battle.board.tiles[y * state.battle.board.width + x]!;
    tile(1, 1).ground = { kind: 'puddle', remaining: null, source: null, potency: 0, restores: null };
    tile(2, 1).air = { kind: 'smoke', remaining: 2, heading: null };
    tile(3, 1).structure = { source: 'fire', remaining: 2, integrity: 5 };

    for (const tactical of [false, true]) {
      const { patterns, inLayer } = draw(sceneOf(state, { tactical }));
      expect(patterns).toEqual(expect.arrayContaining(['ripple@1,1', 'hatch@2,1', 'triangles@3,1']));
      const tint = inLayer('terrain').find((c) => c.name === 'fillRect' && c.state.fillStyle === '--src-water');
      expect(tint!.args).toEqual([1 * CELL + 2, 1 * CELL + 2, CELL - 4, CELL - 4]);
      expect(tint!.state.globalAlpha).toBe(tactical ? 0.5 : 0.35);
      expect(inLayer('structures').some((c) => c.name === 'fillRect' && c.state.fillStyle === 'src-fire')).toBe(true);
    }
  });

  it('counts down timed terrain with one ring segment per round left', () => {
    const state = start();
    state.battle.board.tiles[1 * state.battle.board.width + 1]!.ground = { kind: 'flames', remaining: 3, source: null, potency: 0, restores: null };
    const arcs = draw(sceneOf(state)).inLayer('terrain').filter((c) => c.name === 'arc');
    expect(arcs).toHaveLength(3);
  });

  it('weights a danger outline by the damage aimed at the tile, up to a cap', () => {
    const state = start();
    const danger = [
      { x: 3, y: 5 }, // 23 damage: capped
      { x: 7, y: 5 }, // the Sentinel's 9
      { x: 4, y: 7 }, // the lock-on's 6
      { x: 2, y: 4 }, // the Acolyte's 0
    ];
    const { inLayer } = draw(sceneOf(state, { intents: state.intents, highlights: danger.map((at) => ({ at, tone: 'danger' as const })) }));
    const outlines = inLayer('highlights').filter((c) => c.name === 'strokeRect' && c.state.strokeStyle === 'rubric');
    expect(outlines.map((c) => [c.args[0], c.args[1], c.state.lineWidth])).toEqual([
      [3 * CELL + 3, 5 * CELL + 3, 5.5],
      [7 * CELL + 3, 5 * CELL + 3, 4.5],
      [4 * CELL + 3, 7 * CELL + 3, 3.5],
      [2 * CELL + 3, 4 * CELL + 3, 1.5],
    ]);
  });

  it('draws certain preview tiles solid and conditional ones dashed', () => {
    const state = start();
    const { inLayer } = draw(
      sceneOf(state, {
        highlights: [
          { at: { x: 1, y: 1 }, tone: 'certain' },
          { at: { x: 2, y: 1 }, tone: 'conditional' },
        ],
      }),
    );
    const calls = inLayer('highlights');
    const dashBefore = (x: number) => {
      const i = calls.findIndex((c) => c.name === 'strokeRect' && c.args[0] === x * CELL + 2);
      return calls.slice(0, i).filter((c) => c.name === 'setLineDash').pop()!.args[0];
    };
    expect(dashBefore(1)).toEqual([]);
    expect(dashBefore(2)).toEqual([4, 3]);
  });

  it('numbers every intent and marks a lock-on', () => {
    const state = start();
    const drawn = texts(draw(sceneOf(state, { intents: state.intents })).inLayer('intents'));
    expect(drawn).toEqual(['1', '2', '⌖', '3', '4', '5', '6', '7']);
  });

  it('adds arrows and damage numbers to the intents in Tactical View', () => {
    const state = start();
    const drawn = texts(draw(sceneOf(state, { intents: state.intents, tactical: true })).inLayer('intents'));
    // The Acolyte's 0 is left off; the rest carry their damage before their badge.
    expect(drawn).toEqual(['1', '6', '2', '⌖', '9', '3', '2', '4', '2', '5', '2', '6', '2', '7']);
  });

  it('draws units as woodcut silhouettes, or as flat glyphs in Tactical View', () => {
    const state = start();
    expect(texts(draw(sceneOf(state)).inLayer('units'))).not.toContain('@');
    expect(texts(draw(sceneOf(state, { tactical: true })).inLayer('units'))).toEqual(['@', 'a', 'a', 's', 'i', 'i', 'i', 'i']);
  });

  it('shows forecast damage over its unit, red when it would hurt a friend', () => {
    const state = start();
    const forecast = (unit: number, friendly: boolean) => ({ unit, damage: 7, friendly }) as NonNullable<Overlays['forecasts']>[number];
    const calls = draw(sceneOf(state, { forecasts: [forecast(6, false), forecast(1, true)] })).inLayer('units');
    const marks = calls.filter((c) => c.name === 'fillText' && c.args[0] === '−7');
    // The Apostate at (3,5) is friendly; the Inkling at (3,8) is not.
    expect(marks.map((c) => [c.args[2], c.state.fillStyle])).toEqual([
      [5 * CELL + 2, 'rubric'],
      [8 * CELL + 2, 'lapis'],
    ]);
  });

  it('writes a unit’s statuses in short over it', () => {
    const state = start();
    const unit = state.battle.units.find((u) => u.id === 6)!;
    unit.statuses = { burning: { stacks: 1, remaining: 2 }, wet: { stacks: 1, remaining: 2 } } as typeof unit.statuses;
    expect(texts(draw(sceneOf(state)).inLayer('units'))).toContain('Bur Wet');
  });

  it('paints animation marks: a popup outlined then filled, an impact in its Source', () => {
    const state = start();
    const { inLayer } = draw(
      sceneOf(state),
      frame({
        marks: [
          { kind: 'impact', tiles: [{ x: 3, y: 8 }], progress: 0, source: 'fire' },
          { kind: 'popup', at: { x: 3, y: 8 }, text: '−7', tone: 'damage', progress: 0 },
        ],
      }),
    );
    const calls = inLayer('effects');
    expect(calls.find((c) => c.name === 'fillRect')).toMatchObject({ args: [3 * CELL + 1, 8 * CELL + 1, CELL - 2, CELL - 2], state: { fillStyle: 'src-fire', globalAlpha: 0.45 } });
    const text = calls.filter((c) => c.args[0] === '−7').map((c) => [c.name, c.state.fillStyle]);
    expect(text).toEqual([
      ['strokeText', text[0]![1]],
      ['fillText', 'rubric'],
    ]);
  });

  it('holds marks still and legible when the frame does not move', () => {
    const state = start();
    const { inLayer } = draw(sceneOf(state), frame({ motion: false, marks: [{ kind: 'popup', at: { x: 3, y: 8 }, text: '−7', tone: 'damage', progress: 0 }] }));
    const popup = inLayer('effects').find((c) => c.name === 'fillText')!;
    expect(popup.state.globalAlpha).toBe(1);
    expect(popup.args[2]).toBe(8 * CELL + CELL / 2 - CELL * 0.3);
  });

  it('draws the stride path from the Apostate, and the cursor last', () => {
    const state = start();
    const { inLayer } = draw(sceneOf(state, { cursor: { x: 4, y: 2 }, path: [{ x: 3, y: 4 }, { x: 4, y: 4 }] }));
    const path = inLayer('path').filter((c) => c.name === 'moveTo' || c.name === 'lineTo');
    expect(path.map((c) => c.args)).toEqual([
      [3 * CELL + CELL / 2, 5 * CELL + CELL / 2],
      [3 * CELL + CELL / 2, 4 * CELL + CELL / 2],
      [4 * CELL + CELL / 2, 4 * CELL + CELL / 2],
    ]);
    expect(inLayer('cursor').find((c) => c.name === 'strokeRect')!.args.slice(0, 2)).toEqual([4 * CELL + 1.5, 2 * CELL + 1.5]);
  });

  it('draws loaded sprites in the painted view, and none in Tactical View', () => {
    const state = start();
    const sprites = new Map(['wall', 'floor_1', 'floor_2', 'floor_3', 'floor_high', 'apostate'].map((name) => [name, { name } as unknown as CanvasImageSource]));
    const drawn = (tactical: boolean) => {
      const { ctx, calls } = recordingContext();
      renderScene(ctx, { scene: sceneOf(state, { tactical }), cell: CELL, paint: PAINT, textures: TEXTURES, sprites });
      return new Set(calls.filter((c) => c.name === 'drawImage').map((c) => (c.args[0] as { name: string }).name));
    };
    expect(drawn(false)).toEqual(new Set(['wall', 'floor_1', 'floor_2', 'floor_3', 'floor_high', 'apostate']));
    expect(drawn(true).size).toBe(0);
  });

  it('draws sprites crisp by default, and smoothed for a painted sprite set', () => {
    const state = start();
    const sprites = new Map([['apostate', { name: 'apostate' } as unknown as CanvasImageSource]]);
    const smoothing = (smooth?: boolean) => {
      const { ctx, calls } = recordingContext();
      renderScene(ctx, { scene: sceneOf(state), cell: CELL, paint: PAINT, textures: TEXTURES, sprites, smooth });
      return calls.find((c) => c.name === 'drawImage')!.state.imageSmoothingEnabled;
    };
    expect(smoothing()).toBe(false);
    expect(smoothing(false)).toBe(false);
    expect(smoothing(true)).toBe(true);
  });

  it('draws ground terrain and chasms as sprites when loaded, keeping the countdown ring', () => {
    const state = start();
    const tile = (x: number, y: number) => state.battle.board.tiles[y * state.battle.board.width + x]!;
    tile(1, 1).ground = { kind: 'flames', remaining: 2, source: null, potency: 0, restores: null };
    tile(2, 1).kind = 'chasm';
    const sprites = new Map(['flames', 'chasm'].map((name) => [name, { name } as unknown as CanvasImageSource]));
    const { ctx, calls } = recordingContext();
    renderScene(ctx, { scene: sceneOf(state), cell: CELL, paint: PAINT, textures: TEXTURES, sprites });
    const images = calls.filter((c) => c.name === 'drawImage');
    expect(images.map((c) => [(c.args[0] as { name: string }).name, ...c.args.slice(1)])).toEqual([
      ['chasm', 2 * CELL, 1 * CELL, CELL, CELL],
      ['flames', 1 * CELL, 1 * CELL, CELL, CELL],
    ]);
    expect(calls.filter((c) => c.name === 'arc' && c.state.strokeStyle === 'ink')).toHaveLength(2);
  });

  it('lights the painted page: a warm glow on fire, a vignette over the board; Tactical View has neither', () => {
    const state = start();
    state.battle.board.tiles[1 * state.battle.board.width + 1]!.ground = { kind: 'flames', remaining: 3, source: null, potency: 0, restores: null };
    const gradients = (tactical: boolean) => draw(sceneOf(state, { tactical })).inLayer('lighting').filter((c) => c.name === 'createRadialGradient');
    const painted = gradients(false);
    expect(painted).toHaveLength(2);
    expect(painted[0]!.args.slice(0, 2)).toEqual([1.5 * CELL, 1.5 * CELL]); // the fire's glow, centred on its tile
    expect(gradients(true)).toHaveLength(0);
  });

  it('stands walls up: a shadowed face and a shadow on the floor below an open edge', () => {
    const { inLayer } = draw(sceneOf(start()));
    const shade = inLayer('ground').filter((c) => c.name === 'fillRect' && c.state.fillStyle === '#0b0a10');
    expect(shade.length).toBeGreaterThan(0);
    expect(draw(sceneOf(start(), { tactical: true })).inLayer('ground').some((c) => c.name === 'fillRect' && c.state.fillStyle === '#0b0a10')).toBe(false);
  });

  it('shows health as pips: one per share of max HP, at most ten, coloured by how much is left', () => {
    const pips = (hp: number, maxHp: number) => {
      const { ctx, calls } = recordingContext();
      healthPips(ctx, PAINT, { ...sceneOf(start()).units[0]!, hp, maxHp }, 0, 0, CELL);
      return calls.filter((c) => c.name === 'fillRect').slice(1).map((c) => c.state.fillStyle);
    };
    expect(pips(5, 5)).toEqual(Array(5).fill('ok'));
    expect(pips(2, 5)).toEqual(['amber', 'amber', 'ruleStrong', 'ruleStrong', 'ruleStrong']);
    expect(pips(30, 30)).toHaveLength(10);
    expect(pips(6, 30)).toEqual([...Array(2).fill('rubric'), ...Array(8).fill('ruleStrong')]);
    expect(pips(0, 30).every((f) => f === 'ruleStrong')).toBe(true);
  });

  it('flashes a unit just hit, and shakes the board for a big hit but never the cursor', () => {
    const state = start();
    const sprites = new Map([['apostate', { name: 'apostate' } as unknown as CanvasImageSource]]);
    const { ctx, calls } = recordingContext();
    renderScene(ctx, { scene: sceneOf(state), cell: CELL, paint: PAINT, textures: TEXTURES, sprites, frame: frame({ hits: new Map([[1, 1]]), shake: 0.05 }) });
    const apostate = calls.find((c) => c.name === 'drawImage' && (c.args[0] as { name: string }).name === 'apostate')!;
    expect(apostate.state.filter).toMatch(/brightness/);
    expect(calls.filter((c) => c.name === 'translate')).toHaveLength(LAYERS.length - 1);
  });

  it('leaves a trail in the spell’s Source behind a bolt in flight, only when it moves', () => {
    const travel = (motion: boolean) =>
      draw(sceneOf(start()), frame({ motion, marks: [{ kind: 'travel', from: { x: 0, y: 0 }, to: { x: 6, y: 0 }, progress: 0.8, source: 'fire' }] }))
        .inLayer('effects')
        .filter((c) => c.name === 'fill' && c.state.fillStyle === 'src-fire');
    expect(travel(true).length).toBeGreaterThan(3);
    expect(travel(false)).toHaveLength(1); // the head alone
  });
});
