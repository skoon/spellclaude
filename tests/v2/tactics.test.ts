import { describe, expect, it } from 'vitest';
import { boardFromAscii, blocksMovement, conducts, halfCoverBetween, hasSight, tileAt } from '../../src/tactics/board';
import { applyStatus, tickStatuses } from '../../src/tactics/statuses';
import { applyContact, conduct, imprint, reactTile, setAir, setGround, upkeepTerrain } from '../../src/tactics/terrain';
import { arena, hpLost, only } from './helpers';

const EAST = { dx: 1, dy: 0 };

describe('board', () => {
  it('reads every map glyph', () => {
    const board = boardFromAscii(['#.x=O', ',~%&-', '+....']);
    expect(tileAt(board, { x: 0, y: 0 })?.kind).toBe('wall');
    expect(tileAt(board, { x: 2, y: 0 })?.integrity).toBe(12);
    expect(tileAt(board, { x: 3, y: 0 })?.kind).toBe('shelf');
    expect(tileAt(board, { x: 4, y: 0 })?.kind).toBe('chasm');
    expect(['rubble', 'puddle', 'oil', 'ink', 'ice'].map((g, x) => tileAt(board, { x, y: 1 })?.ground?.kind === g)).toEqual([true, true, true, true, true]);
    expect(conducts(board, { x: 0, y: 2 })).toBe(true);
    expect(() => boardFromAscii(['..', '.'])).toThrow(/Ragged/);
    expect(() => boardFromAscii(['.?'])).toThrow(/Unknown/);
  });

  it('lets chasms be entered (you fall) but not walls or objects', () => {
    const board = boardFromAscii(['#x=O.']);
    expect([0, 1, 2, 3, 4].map((x) => blocksMovement(board, { x, y: 0 }))).toEqual([true, true, true, false, false]);
  });

  it('blocks sight with walls, objects, smoke and steam, and with terrain higher than both ends', () => {
    const a = arena();
    expect(hasSight(a.state.board, { x: 1, y: 1 }, { x: 8, y: 1 })).toBe(true);
    setAir(a.ctx, { x: 4, y: 1 }, 'smoke', 2);
    expect(hasSight(a.state.board, { x: 1, y: 1 }, { x: 8, y: 1 })).toBe(false);

    const hill = boardFromAscii(['.....'], ['00300']);
    expect(hasSight(hill, { x: 0, y: 0 }, { x: 4, y: 0 })).toBe(false);
  });

  it('applies half cover only from the protected side, and not from higher ground', () => {
    const flat = boardFromAscii(['.,...']);
    expect(halfCoverBetween(flat, { x: 0, y: 0 }, { x: 2, y: 0 })).toBe(true);
    expect(halfCoverBetween(flat, { x: 4, y: 0 }, { x: 2, y: 0 })).toBe(false);
    const high = boardFromAscii(['.,...'], ['10000']);
    expect(halfCoverBetween(high, { x: 0, y: 0 }, { x: 2, y: 0 })).toBe(false);
  });
});

describe('statuses', () => {
  it('escalates Chill to Frozen at two stacks', () => {
    const a = arena();
    const foe = a.foe(5, 3);
    applyStatus(a.ctx, foe, 'chill');
    expect(foe.statuses.chill?.stacks).toBe(1);
    applyStatus(a.ctx, foe, 'chill');
    expect(foe.statuses.chill).toBeUndefined();
    expect(foe.statuses.frozen).toBeDefined();
  });

  it('freezes a Wet unit on the first touch of frost', () => {
    const a = arena();
    const foe = a.foe(5, 3);
    applyStatus(a.ctx, foe, 'wet');
    applyStatus(a.ctx, foe, 'chill');
    expect(foe.statuses.frozen).toBeDefined();
    expect(foe.statuses.wet).toBeUndefined();
  });

  it('lets water put out fire, fire boil off water, and fire thaw ice', () => {
    const a = arena();
    const foe = a.foe(5, 3);
    applyStatus(a.ctx, foe, 'burning');
    applyStatus(a.ctx, foe, 'wet');
    expect(Object.keys(foe.statuses)).toEqual(['wet']);

    applyStatus(a.ctx, foe, 'burning');
    expect(Object.keys(foe.statuses)).toEqual([]);

    applyStatus(a.ctx, foe, 'chill');
    applyStatus(a.ctx, foe, 'chill');
    applyStatus(a.ctx, foe, 'burning');
    expect(Object.keys(foe.statuses)).toEqual(['burning']);
  });

  it('cannot add Chill to something already Frozen', () => {
    const a = arena();
    const foe = a.foe(5, 3);
    applyStatus(a.ctx, foe, 'frozen');
    applyStatus(a.ctx, foe, 'chill');
    expect(foe.statuses.chill).toBeUndefined();
  });

  it('counts durations down and keeps until-consumed statuses', () => {
    const a = arena();
    const foe = a.foe(5, 3);
    applyStatus(a.ctx, foe, 'wet');
    applyStatus(a.ctx, foe, 'staggered');
    tickStatuses(a.ctx, foe);
    expect(foe.statuses.wet).toBeDefined();
    tickStatuses(a.ctx, foe);
    expect(foe.statuses.wet).toBeUndefined();
    expect(foe.statuses.staggered).toBeDefined();
  });
});

describe('terrain reactions', () => {
  const at = { x: 4, y: 3 };
  const react = (ground: Parameters<typeof setGround>[2] | null, source: Parameters<typeof reactTile>[2], air?: Parameters<typeof setAir>[2]) => {
    const a = arena();
    if (ground) setGround(a.ctx, at, ground, null);
    if (air) setAir(a.ctx, at, air, 2);
    const reaction = reactTile(a.ctx, at, source, EAST, 1, 6, new Set());
    const tile = tileAt(a.state.board, at)!;
    return { a, reaction, ground: tile.ground?.kind ?? null, air: tile.air?.kind ?? null };
  };

  it.each([
    ['puddle', 'fire', 'evaporate', null, 'steam'],
    ['ice', 'fire', 'melt', 'puddle', null],
    ['oil', 'fire', 'ignite', 'flames', null],
    ['ink', 'fire', 'ignite', 'flames', null],
    ['puddle', 'frost', 'freeze', 'ice', null],
    ['flames', 'frost', 'extinguish', null, 'smoke'],
    ['oil', 'lightning', 'spark', 'flames', null],
    ['ice', 'stone', 'shatter', null, null],
    ['flames', 'water', 'douse', null, 'smoke'],
    ['ink', 'water', 'dilute', null, null],
  ] as const)('%s + %s → %s', (ground, source, reaction, groundAfter, airAfter) => {
    const result = react(ground, source);
    expect(result.reaction).toBe(reaction);
    expect(result.ground).toBe(groundAfter);
    expect(result.air).toBe(airAfter);
  });

  it('condenses steam hit by frost into a puddle', () => {
    const result = react(null, 'frost', 'steam');
    expect(result.reaction).toBe('condense');
    expect(result.ground).toBe('puddle');
    expect(result.air).toBeNull();
  });

  it('has no reaction for inert pairs', () => {
    expect(react('puddle', 'stone').reaction).toBeNull();
    expect(react(null, 'fire').reaction).toBeNull();
  });

  it('freezes whoever is standing in a puddle that frost touches', () => {
    const a = arena();
    const foe = a.foe(4, 3);
    setGround(a.ctx, at, 'puddle', null);
    reactTile(a.ctx, at, 'frost', EAST, 1, 6, new Set());
    expect(foe.statuses.frozen).toBeDefined();
  });

  it('shatters ice under a unit for 2 damage', () => {
    const a = arena();
    const foe = a.foe(4, 3);
    setGround(a.ctx, at, 'ice', 2);
    reactTile(a.ctx, at, 'stone', EAST, 1, 6, new Set());
    expect(hpLost(a.events, foe)).toBe(2);
  });

  it('lets wind fan flames downwind and blow air effects two tiles', () => {
    const fan = react('flames', 'wind');
    expect(fan.reaction).toBe('fan');
    expect(tileAt(fan.a.state.board, { x: 5, y: 3 })?.ground?.kind).toBe('flames');

    const blow = react(null, 'wind', 'smoke');
    expect(blow.reaction).toBe('blow');
    expect(tileAt(blow.a.state.board, at)?.air).toBeNull();
    expect(tileAt(blow.a.state.board, { x: 6, y: 3 })?.air?.kind).toBe('smoke');
  });
});

describe('conduction', () => {
  it('floods connected puddles and metal, shocking everyone in the circuit with +2 if wet', () => {
    const a = arena({
      map: ['##########', '#.~~~=~..#', '#........#', '##########'],
    });
    const near = a.foe(2, 1);
    const far = a.foe(6, 1);
    const dry = a.foe(2, 2);
    applyStatus(a.ctx, near, 'wet');

    const result = conduct(a.ctx, { x: 3, y: 1 }, 1, 8, new Set());
    expect(result.tiles).toHaveLength(5);
    expect(result.units.sort()).toEqual([near.id, far.id].sort());
    expect(hpLost(a.events, near)).toBe(4 + 2);
    expect(hpLost(a.events, far)).toBe(4);
    expect(hpLost(a.events, dry)).toBe(0);
    expect(far.statuses.shocked).toBeDefined();
  });

  it('skips units the lightning already struck directly', () => {
    const a = arena({ map: ['#####', '#~~~#', '#####'] });
    const struck = a.foe(1, 1);
    const result = conduct(a.ctx, { x: 2, y: 1 }, 1, 8, new Set([struck.id]));
    expect(result.units).toEqual([]);
  });

  it('shocks each body in a circuit once, however many of its tiles one clause touches', () => {
    const a = arena({ map: ['######', '#~~~~#', '######'] });
    const wader = a.foe(3, 1);
    const struck = new Set<number>();
    conduct(a.ctx, { x: 1, y: 1 }, 1, 8, struck);
    const second = conduct(a.ctx, { x: 2, y: 1 }, 1, 8, struck);
    expect(second.units).toEqual([]);
    expect(hpLost(a.events, wader)).toBe(4);
  });
});

describe('contact and upkeep', () => {
  it('applies each ground effect to whoever stands on it', () => {
    const a = arena();
    const foe = a.foe(4, 3);
    setGround(a.ctx, { x: 4, y: 3 }, 'flames', 2);
    applyContact(a.ctx, foe, null);
    expect(hpLost(a.events, foe)).toBe(3);
    expect(foe.statuses.burning).toBeDefined();

    setGround(a.ctx, { x: 4, y: 3 }, 'charged', 1);
    applyContact(a.ctx, foe, null);
    expect(foe.statuses.shocked).toBeDefined();
  });

  it('spreads flames into adjacent flammable ground, but not twice in one round', () => {
    const a = arena({ map: ['#######', '#.%%%.#', '#######'] });
    setGround(a.ctx, { x: 2, y: 1 }, 'flames', 5);
    upkeepTerrain(a.ctx);
    expect(tileAt(a.state.board, { x: 3, y: 1 })?.ground?.kind).toBe('flames');
    expect(tileAt(a.state.board, { x: 4, y: 1 })?.ground?.kind).toBe('oil');
  });

  it('thaws a frozen permanent channel back into water', () => {
    const a = arena({ map: ['#####', '#~..#', '#####'] });
    reactTile(a.ctx, { x: 1, y: 1 }, 'frost', EAST, 1, 6, new Set());
    for (let i = 0; i < 3; i++) upkeepTerrain(a.ctx);
    const ground = tileAt(a.state.board, { x: 1, y: 1 })?.ground;
    expect(ground?.kind).toBe('puddle');
    expect(ground?.remaining).toBeNull();
  });

  it('imprints each Source as its own terrain, with charged ground lasting one round', () => {
    const a = arena();
    imprint(a.ctx, { x: 2, y: 2 }, 'lightning', EAST);
    imprint(a.ctx, { x: 3, y: 2 }, 'wind', EAST);
    expect(tileAt(a.state.board, { x: 2, y: 2 })?.ground).toMatchObject({ kind: 'charged', remaining: 1 });
    expect(tileAt(a.state.board, { x: 3, y: 2 })?.air).toMatchObject({ kind: 'gust', heading: EAST });
  });

  it('pushes units standing in a gust lane at round start', () => {
    const a = arena();
    const foe = a.foe(3, 3);
    setAir(a.ctx, { x: 3, y: 3 }, 'gust', 2, EAST);
    upkeepTerrain(a.ctx);
    expect({ x: foe.x, y: foe.y }).toEqual({ x: 4, y: 3 });
    expect(only(a.events, 'displaced')).toHaveLength(1);
  });
});
