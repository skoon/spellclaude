import { SLICE_SPELLS, beginReadingRoom, type EncounterState } from '@engine/api';
import { describe, expect, it } from 'vitest';
import { buildScene, dangerByTile } from '@/features/board/scene';

const start = (): EncounterState => beginReadingRoom(SLICE_SPELLS).state;
const tileAt = (state: EncounterState, x: number, y: number) => state.battle.board.tiles[y * state.battle.board.width + x]!;

describe('buildScene', () => {
  it('lays tiles out row-major, carrying terrain, structures and their rounds left', () => {
    const state = start();
    tileAt(state, 2, 1).ground = { kind: 'puddle', remaining: 3, source: null, potency: 0, restores: null };
    tileAt(state, 4, 2).air = { kind: 'smoke', remaining: null, heading: null };
    tileAt(state, 6, 3).structure = { source: 'stone', remaining: 2, integrity: 10 };
    const { width, height } = state.battle.board;

    const scene = buildScene(state.battle, { cursor: { x: 0, y: 0 } });

    expect(scene.width).toBe(width);
    expect(scene.height).toBe(height);
    expect(scene.tiles).toHaveLength(width * height);
    expect(scene.tiles[1 * width + 2]).toMatchObject({ x: 2, y: 1, ground: 'puddle', groundTurns: 3, air: null });
    expect(scene.tiles[2 * width + 4]).toMatchObject({ x: 4, y: 2, air: 'smoke', ground: null });
    expect(scene.tiles[3 * width + 6]).toMatchObject({ structure: { source: 'stone', turns: 2 } });
  });

  it('marks fixtures on their tiles, used or not', () => {
    const state = start();
    state.fixtures[1]!.used = true;
    const scene = buildScene(state.battle, { cursor: { x: 0, y: 0 }, fixtures: state.fixtures });
    const { width } = state.battle.board;
    expect(scene.tiles[1 * width + 5]!.fixture).toEqual({ kind: 'lever', used: false });
    expect(scene.tiles[6 * width + 4]!.fixture).toEqual({ kind: 'brazier', used: true });
    expect(scene.tiles.filter((t) => t.fixture)).toHaveLength(2);
  });

  it('shows only living units, with their statuses by id', () => {
    const state = start();
    const inkling = state.battle.units.find((u) => u.id === 6)!;
    inkling.alive = false;
    const apostate = state.battle.units.find((u) => u.id === state.player)!;
    apostate.statuses = { burning: { stacks: 1, remaining: 2 } } as typeof apostate.statuses;

    const scene = buildScene(state.battle, { cursor: { x: 0, y: 0 } });

    expect(scene.units.map((u) => u.id)).toEqual([1, 2, 3, 4, 5, 7, 8]);
    expect(scene.units[0]).toMatchObject({ name: 'Apostate', glyph: '@', team: 'player', x: 3, y: 5, statuses: ['burning'] });
  });

  it('places each intent at its unit and marks lock-ons and channels', () => {
    const state = start();
    const scene = buildScene(state.battle, { cursor: { x: 0, y: 0 }, intents: state.intents });

    expect(scene.intents.map((i) => i.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const lockOn = scene.intents.find((i) => i.unit === 3)!;
    expect(lockOn).toMatchObject({ from: { x: 9, y: 8 }, moveTo: { x: 6, y: 8 }, damage: 6, mark: 'lock_on' });
    expect(scene.intents.find((i) => i.unit === 4)!.mark).toBeNull();

    const channelling = structuredClone(state.intents);
    channelling[0] = { ...channelling[0]!, kind: 'channel', channelStarted: false };
    channelling[1] = { ...channelling[1]!, kind: 'channel', channelStarted: true };
    const marks = buildScene(state.battle, { cursor: { x: 0, y: 0 }, intents: channelling }).intents.map((i) => i.mark);
    expect(marks.slice(0, 2)).toEqual(['channel', 'channel_landing']);
  });

  it('drops the intents of units that have died', () => {
    const state = start();
    state.battle.units.find((u) => u.id === 6)!.alive = false;
    const scene = buildScene(state.battle, { cursor: { x: 0, y: 0 }, intents: state.intents });
    expect(scene.intents.map((i) => i.unit)).toEqual([2, 3, 4, 5, 7, 8]);
  });

  it('passes the overlays through, defaulting to none and the painted view', () => {
    const state = start();
    const bare = buildScene(state.battle, { cursor: { x: 2, y: 3 } });
    expect(bare).toMatchObject({ cursor: { x: 2, y: 3 }, highlights: [], forecasts: [], intents: [], path: null, tactical: false });

    const dressed = buildScene(state.battle, {
      cursor: { x: 2, y: 3 },
      highlights: [{ at: { x: 1, y: 1 }, tone: 'reach' }],
      path: [{ x: 3, y: 4 }],
      tactical: true,
    });
    expect(dressed).toMatchObject({ highlights: [{ at: { x: 1, y: 1 }, tone: 'reach' }], path: [{ x: 3, y: 4 }], tactical: true });
  });
});

describe('dangerByTile', () => {
  it('sums the damage every intent aims at each tile', () => {
    const state = start();
    const danger = dangerByTile(buildScene(state.battle, { cursor: { x: 0, y: 0 }, intents: state.intents }));
    // The Apostate's tile: Acolyte 0 + lock-on 6 + Sentinel 9 + four Inklings at 2.
    expect(danger.get('3,5')).toBe(23);
    expect(danger.get('4,7')).toBe(6);
    expect(danger.get('2,4')).toBe(0);
    expect(danger.has('0,0')).toBe(false);
  });
});
