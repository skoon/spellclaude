import { describe, expect, it } from 'vitest';
import {
  BRINE_SURGE,
  EMBER_BOLT,
  FLINT_RAMPART,
  LEAPING_STORM_LANCE,
  RIME_SHARD_OF_SPLINTERS,
  clause,
  link,
  type Incantation,
} from '../../src/grammar';
import { castSpell, planCast } from '../../src/resolution/cast';
import { causeRecord, pushUnit, resolve } from '../../src/resolution/engine';
import { flightPath } from '../../src/resolution/geometry';
import { beginRound, beginTurn, endRound, endTurn, stride } from '../../src/resolution/round';
import { tileAt } from '../../src/tactics/board';
import { applyStatus } from '../../src/tactics/statuses';
import { setGround } from '../../src/tactics/terrain';
import type { QueuedClause } from '../../src/tactics/types';
import { arena, hpLost, only, pathsBegun } from './helpers';

const spell = (primary: Incantation['primary'], links: Incantation['links'] = []): Incantation => ({ name: null, primary, links });
const cast = (a: ReturnType<typeof arena>, target: { x: number; y: number }, slot = 's0') =>
  castSpell(a.ctx, a.me.id, slot, target, { forceParadox: 'none' });

describe('projectile flight', () => {
  it('a bolt along an exact diagonal passes the units beside its line and hits the one on it', () => {
    const a = arena({ spells: [EMBER_BOLT], at: { x: 2, y: 1 } });
    const beside = a.ally(3, 3);
    const other = a.foe(3, 1);
    const target = a.foe(4, 3);
    cast(a, { x: 4, y: 3 });
    expect(hpLost(a.events, beside)).toBe(0);
    expect(hpLost(a.events, other)).toBe(0);
    expect(hpLost(a.events, target)).toBeGreaterThan(0);
  });

  it('flies one step at a time, each step to a neighbouring tile', () => {
    for (const [from, to] of [[{ x: 0, y: 0 }, { x: 5, y: 2 }], [{ x: 6, y: 6 }, { x: 1, y: 4 }], [{ x: 3, y: 3 }, { x: 3, y: 0 }]] as const) {
      const path = flightPath(from, to);
      expect(path[path.length - 1]).toEqual(to);
      [from, ...path].slice(1).forEach((step, i) => {
        const prev = [from, ...path][i]!;
        expect(Math.max(Math.abs(step.x - prev.x), Math.abs(step.y - prev.y))).toBe(1);
      });
    }
  });
});

describe('the six steps', () => {
  it('runs every clause through Strike, Afflict, Move, Shape, Settle, Echo in order', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    a.foe(5, 3);
    cast(a, { x: 5, y: 3 });
    expect(only(a.events, 'step').map((e) => e.step)).toEqual(['strike', 'afflict', 'move', 'shape', 'settle', 'echo']);
  });

  it('strikes every target before any of them is afflicted or killed', () => {
    const a = arena({ spells: [spell(clause('beam', 'fire'))] });
    const first = a.foe(2, 3, { maxHp: 3 });
    const second = a.foe(3, 3);
    cast(a, { x: 5, y: 3 });
    const kinds = a.events.map((e) => e.kind);
    expect(kinds.lastIndexOf('damage')).toBeLessThan(kinds.indexOf('status.applied'));
    expect(kinds.indexOf('died')).toBeGreaterThan(kinds.lastIndexOf('status.applied'));
    expect(first.alive).toBe(false);
    expect(hpLost(a.events, second)).toBe(6);
  });
});

describe('the Resolution Queue', () => {
  it('finishes the primary before any linked clause, then runs links in written order', () => {
    const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS] });
    const target = a.foe(4, 3);
    applyStatus(a.ctx, target, 'frozen');
    cast(a, { x: 4, y: 3 });

    expect(pathsBegun(a.events)).toEqual(['primary', '0', '1']);
    const primaryDone = a.events.findIndex((e) => e.kind === 'clause.completed' && e.path.length === 0);
    const firstLink = a.events.findIndex((e) => e.kind === 'clause.begun' && e.path.length === 1);
    expect(primaryDone).toBeLessThan(firstLink);
  });

  it('is breadth-first: siblings resolve before a nested link', () => {
    const bolt = () => clause('projectile', 'fire');
    const nested = spell(bolt(), [link('on_impact', clause('zone', 'fire', [], ['gentle']), { links: [link('on_impact', bolt())] }), link('on_impact', clause('zone', 'water', [], ['gentle']))]);
    const a = arena({ spells: [nested] });
    a.foe(4, 3);
    cast(a, { x: 4, y: 3 });
    expect(pathsBegun(a.events)).toEqual(['primary', '0', '1', '0.0']);
  });
});

describe('conditions', () => {
  it('see the target the instant before the hit lands', () => {
    // A wet target is frozen by the shard itself — but it was not Frozen when struck.
    const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS] });
    const target = a.foe(4, 3);
    applyStatus(a.ctx, target, 'wet');
    cast(a, { x: 4, y: 3 });

    expect(target.statuses.frozen).toBeDefined();
    expect(only(a.events, 'queue.skipped').map((e) => e.reason)).toEqual(['condition_not_met']);
    expect(pathsBegun(a.events)).toEqual(['primary', '0']);
  });

  it('pay off on the second beat of the combo, consuming the status', () => {
    const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS] });
    const target = a.foe(4, 3);
    const behind = a.foe(6, 3);
    applyStatus(a.ctx, target, 'wet');
    cast(a, { x: 4, y: 3 });
    a.me.ap = 3;
    a.me.mana = 16;
    a.state.units[0]!.spells[0]!.cooldown = 0;
    a.mark();
    cast(a, { x: 4, y: 3 });

    expect(pathsBegun(a.since())).toEqual(['primary', '0', '1']);
    expect(only(a.since(), 'status.removed').some((e) => e.status === 'frozen' && e.reason === 'consumed')).toBe(true);
    // 6 base + 3 for consuming.
    expect(only(a.since(), 'damage').find((e) => e.unit === behind.id)?.amount).toBe(9);
  });

  it('fizzle when something else consumed the status first', () => {
    const doubleConsume = spell(clause('projectile', 'frost'), [
      link('on_impact', clause('zone', 'fire', [], ['gentle']), { condition: { kind: 'target_status', status: 'wet', consume: true } }),
      link('on_impact', clause('zone', 'water', [], ['gentle']), { condition: { kind: 'target_status', status: 'wet', consume: true } }),
    ]);
    const a = arena({ spells: [doubleConsume] });
    const target = a.foe(4, 3);
    applyStatus(a.ctx, target, 'wet');
    applyStatus(a.ctx, target, 'frozen');
    cast(a, { x: 4, y: 3 });
    expect(only(a.events, 'queue.skipped').map((e) => e.reason)).toContain('consumed_elsewhere');
  });

  it('can check terrain and the anchor tile', () => {
    const onPuddle = spell(clause('projectile', 'stone'), [
      link('on_impact', clause('zone', 'frost', [], ['gentle']), { condition: { kind: 'target_terrain', terrain: 'puddle', consume: false } }),
    ]);
    const dry = arena({ spells: [onPuddle] });
    dry.foe(4, 3);
    cast(dry, { x: 4, y: 3 });
    expect(pathsBegun(dry.events)).toEqual(['primary']);

    const wet = arena({ spells: [onPuddle] });
    wet.foe(4, 3);
    setGround(wet.ctx, { x: 4, y: 3 }, 'puddle', null);
    cast(wet, { x: 4, y: 3 });
    expect(pathsBegun(wet.events)).toEqual(['primary', '0']);
  });
});

describe('the Five Seals', () => {
  const queued = (a: ReturnType<typeof arena>, incantation: Incantation, cause: number): QueuedClause => ({
    cause,
    generation: 0,
    caster: a.me.id,
    incantation,
    path: [],
    aim: { origin: { x: a.me.x, y: a.me.y }, target: { x: 4, y: 3 }, heading: { dx: 1, dy: 0 } },
    anchorUnit: null,
    consume: null,
    surge: false,
    sourceOverride: null,
  });

  it('pay once: triggered clauses never cost resources', () => {
    const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS] });
    applyStatus(a.ctx, a.foe(4, 3), 'frozen');
    cast(a, { x: 4, y: 3 });
    expect(only(a.events, 'cast.paid')).toHaveLength(1);
    expect(a.me.mana).toBe(16 - 8);
  });

  it('one echo per target per cause', () => {
    const incantation = spell(clause('projectile', 'fire'), [link('on_impact', clause('zone', 'water', [], ['gentle']))]);
    const a = arena();
    a.foe(4, 3);
    const q = queued(a, incantation, 99);
    resolve(a.ctx, { q });
    a.foe(4, 3).alive = false;
    resolve(a.ctx, { q });
    expect(pathsBegun(a.events).filter((p) => p === '0')).toHaveLength(1);
    expect(only(a.events, 'queue.sealed').map((e) => e.seal)).toContain('one_echo_per_target');
  });

  it('generation limit: an over-deep chain stops, even if validation was bypassed', () => {
    const gentle = () => clause('zone', 'water', [], ['gentle']);
    let links = [link('on_impact', gentle())];
    for (let i = 0; i < 5; i++) links = [link('on_impact', gentle(), { links })];
    const tower = spell(clause('projectile', 'stone'), links);
    const a = arena();
    a.foe(4, 3);
    resolve(a.ctx, { q: queued(a, tower, 7) });

    const generations = only(a.events, 'clause.begun').map((e) => e.generation);
    expect(Math.max(...generations)).toBe(3);
    expect(only(a.events, 'queue.sealed').map((e) => e.seal)).toContain('generation_limit');
  });

  it('tile once: a tile reacts to one cause only once', () => {
    const boil = spell(clause('projectile', 'fire'), [link('on_impact', clause('zone', 'fire', [], ['gentle']))]);
    const a = arena({ spells: [boil] });
    a.foe(4, 3);
    setGround(a.ctx, { x: 4, y: 3 }, 'puddle', null);
    setGround(a.ctx, { x: 5, y: 3 }, 'puddle', null);
    cast(a, { x: 4, y: 3 });

    const evaporations = only(a.events, 'terrain.reacted').filter((e) => e.reaction === 'evaporate');
    expect(evaporations.map((e) => `${e.at.x},${e.at.y}`).sort()).toEqual(['4,3', '5,3']);
  });

  it('queue ceiling: a cause stops after 64 clauses and says so', () => {
    const a = arena();
    a.foe(4, 3);
    causeRecord(a.state, 5).entries = 64;
    resolve(a.ctx, { q: queued(a, EMBER_BOLT, 5) });
    expect(only(a.events, 'queue.sealed').map((e) => e.seal)).toEqual(['queue_ceiling']);
    expect(only(a.events, 'damage')).toHaveLength(0);
  });

  it('mutually chained traps each spring exactly once', () => {
    const chainTrap = spell(clause('trap', 'lightning', ['chain']));
    const a = arena({ spells: [chainTrap, chainTrap], at: { x: 2, y: 3 } });
    castSpell(a.ctx, a.me.id, 's0', { x: 4, y: 3 }, { forceParadox: 'none' });
    castSpell(a.ctx, a.me.id, 's1', { x: 5, y: 3 }, { forceParadox: 'none' });
    expect(a.state.persistents.filter((p) => p.kind === 'trap')).toHaveLength(2);

    const walker = a.foe(4, 2);
    a.mark();
    stride(a.ctx, walker.id, [{ x: 4, y: 3 }]);
    expect(only(a.since(), 'persistent.triggered')).toHaveLength(2);
    expect(a.state.persistents.filter((p) => p.kind === 'trap')).toHaveLength(0);
  });
});

describe('forms', () => {
  it('projectile: stops at the first unit, and Selective passes through allies', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    const first = a.foe(3, 3);
    const second = a.foe(5, 3);
    cast(a, { x: 6, y: 3 });
    expect(hpLost(a.events, first)).toBe(7);
    expect(hpLost(a.events, second)).toBe(0);

    const b = arena({ spells: [spell(clause('projectile', 'fire', [], ['selective']))] });
    const ally = b.ally(3, 3);
    const foe = b.foe(5, 3);
    cast(b, { x: 6, y: 3 });
    expect(hpLost(b.events, ally)).toBe(0);
    expect(hpLost(b.events, foe)).toBe(7);
  });

  it('bounce: reflects off a wall and comes back — into you, unless Selective', () => {
    const reckless = arena({ spells: [spell(clause('projectile', 'stone', ['bounce']))], at: { x: 6, y: 3 } });
    reckless.foe(4, 3);
    cast(reckless, { x: 8, y: 3 });
    expect(only(reckless.events, 'vector.bounced').length).toBeGreaterThan(0);
    expect(hpLost(reckless.events, reckless.me)).toBe(7);

    const careful = arena({ spells: [spell(clause('projectile', 'stone', ['bounce'], ['selective']))], at: { x: 6, y: 3 } });
    // Reach 6: out 2, reflect, back 2 through you, and one more.
    const behind = careful.foe(5, 3);
    cast(careful, { x: 8, y: 3 });
    expect(hpLost(careful.events, careful.me)).toBe(0);
    expect(hpLost(careful.events, behind)).toBe(7);
  });

  it('pierce: passes through two units and stops in the third', () => {
    const a = arena({ spells: [spell(clause('projectile', 'fire', ['pierce']))] });
    const units = [a.foe(2, 3), a.foe(3, 3), a.foe(4, 3), a.foe(5, 3)];
    cast(a, { x: 7, y: 3 });
    expect(units.map((u) => hpLost(a.events, u) > 0)).toEqual([true, true, true, false]);
  });

  it('split: three half-strength shards fan out from where it stopped', () => {
    const a = arena({ spells: [spell(clause('projectile', 'fire', ['split']))] });
    a.foe(4, 3);
    const flank = a.foe(6, 1);
    cast(a, { x: 4, y: 3 });
    expect(only(a.events, 'vector.split')).toHaveLength(1);
    expect(hpLost(a.events, flank)).toBe(3);
  });

  it('home: curves toward an enemy off the aimed line', () => {
    const a = arena({ spells: [spell(clause('projectile', 'fire', ['home']))] });
    const prey = a.foe(4, 5);
    cast(a, { x: 6, y: 3 });
    expect(hpLost(a.events, prey)).toBe(6);
  });

  it('beam: strikes everyone on the line and stops at a wall', () => {
    const a = arena({ map: ['##########', '#....#...#', '##########'], spells: [spell(clause('beam', 'fire'))], at: { x: 1, y: 1 } });
    const near = a.foe(2, 1);
    const mid = a.foe(4, 1);
    const beyond = a.foe(6, 1);
    cast(a, { x: 5, y: 1 });
    expect([near, mid, beyond].map((u) => hpLost(a.events, u))).toEqual([6, 6, 0]);
  });

  it('cone: a nine-tile fan when cast straight', () => {
    const a = arena({ spells: [spell(clause('cone', 'fire'))] });
    cast(a, { x: 3, y: 3 });
    expect(only(a.events, 'footprint')[0]!.tiles).toHaveLength(9);
  });

  it('wave: pushes a packed line together without it colliding with itself', () => {
    const a = arena({ spells: [BRINE_SURGE] });
    const front = a.foe(3, 3);
    const back = a.foe(4, 3);
    cast(a, { x: 6, y: 3 });
    expect(only(a.events, 'collided')).toHaveLength(0);
    expect([front.x, back.x]).toEqual([4, 5]);
    expect(front.statuses.wet && back.statuses.wet).toBeTruthy();
    expect(tileAt(a.state.board, { x: 2, y: 3 })?.ground?.kind).toBe('puddle');
  });

  it('solid wall: blocks movement and sight, and shoves an occupant aside leaving it Staggered', () => {
    const a = arena({ spells: [FLINT_RAMPART] });
    const occupant = a.foe(4, 3);
    cast(a, { x: 4, y: 3 });
    expect(tileAt(a.state.board, { x: 4, y: 2 })?.structure?.source).toBe('stone');
    expect(occupant.x).toBe(5);
    expect(occupant.statuses.staggered).toBeDefined();
    expect(tileAt(a.state.board, { x: 4, y: 3 })?.structure?.remaining).toBe(3);
  });

  it('curtain wall: harms whatever crosses it', () => {
    const a = arena({ spells: [spell(clause('wall', 'fire'))] });
    cast(a, { x: 4, y: 3 });
    const walker = a.foe(5, 3);
    stride(a.ctx, walker.id, [{ x: 4, y: 3 }]);
    expect(hpLost(a.events, walker)).toBe(4);
    expect(walker.statuses.burning).toBeDefined();
  });

  it('zone: strikes on landing and again each round, but counts as an impact only once per unit', () => {
    const counted = spell(clause('zone', 'fire'), [link('on_impact', clause('projectile', 'water', [], ['gentle']))]);
    const a = arena({ spells: [counted] });
    const inside = a.foe(4, 3, { maxHp: 60 });
    cast(a, { x: 4, y: 3 });
    beginRound(a.ctx);
    expect(only(a.events, 'damage').filter((e) => e.unit === inside.id && e.source === 'fire')).toHaveLength(2);
    expect(pathsBegun(a.events).filter((p) => p === '0')).toHaveLength(1);
  });

  it('trap: waits hidden, springs on entry, and only then echoes', () => {
    const snare = spell(clause('trap', 'frost'), [link('on_impact', clause('zone', 'water', [], ['gentle', 'imprint']))]);
    const a = arena({ spells: [snare] });
    cast(a, { x: 4, y: 3 });
    expect(pathsBegun(a.events)).toEqual(['primary']);

    const walker = a.foe(5, 3);
    a.mark();
    stride(a.ctx, walker.id, [{ x: 4, y: 3 }]);
    expect(hpLost(a.since(), walker)).toBe(8);
    expect(pathsBegun(a.since())).toEqual(['primary', '0']);
    expect(tileAt(a.state.board, { x: 4, y: 3 })?.ground?.kind).toBe('puddle');
  });

  it('after delay: fires a round later from where the trap was sprung', () => {
    const snare = spell(clause('trap', 'stone'), [link('after_delay', clause('wave', 'wind', [], ['forceful', 'selective']), { delay: 1 })]);
    const a = arena({ spells: [snare] });
    cast(a, { x: 3, y: 3 });
    const walker = a.foe(3, 2);
    stride(a.ctx, walker.id, [{ x: 3, y: 3 }]);
    const victim = a.foe(4, 3);
    expect(a.state.persistents.some((p) => p.kind === 'delayed')).toBe(true);

    a.mark();
    endRound(a.ctx);
    beginRound(a.ctx);
    expect(only(a.since(), 'displaced').some((e) => e.unit === victim.id)).toBe(true);
  });

  it('refuses to resolve a sealed Form rather than guessing', () => {
    const a = arena({ spells: [spell(clause('shield', 'stone'))] });
    expect(planCast(a.ctx, a.me.id, 's0', { x: 2, y: 3 })).toEqual({ ok: false, error: 'sealed' });
  });
});

describe('behaviours', () => {
  it('chain: leaps twice at 75%, further through water', () => {
    const a = arena({ spells: [spell(clause('projectile', 'lightning', ['chain']))] });
    const first = a.foe(3, 3);
    const second = a.foe(6, 3);
    const third = a.foe(2, 6);
    cast(a, { x: 3, y: 3 });
    expect([first, second, third].map((u) => hpLost(a.events, u))).toEqual([8, 6, 0]);

    const b = arena({ spells: [spell(clause('projectile', 'lightning', ['chain']))] });
    const wetFirst = b.foe(3, 3);
    const farSecond = b.foe(8, 3);
    applyStatus(b.ctx, wetFirst, 'wet');
    cast(b, { x: 3, y: 3 });
    expect(hpLost(b.events, farSecond)).toBe(6);
  });

  it('chain: never leaps back to its caster', () => {
    const a = arena({ spells: [spell(clause('projectile', 'lightning', ['chain']))] });
    a.foe(2, 3);
    cast(a, { x: 2, y: 3 });
    expect(hpLost(a.events, a.me)).toBe(0);
  });

  it('linger: leaves a lingering zone that strikes again next round', () => {
    const a = arena({ spells: [spell(clause('projectile', 'fire', ['linger']))] });
    const foe = a.foe(4, 3, { maxHp: 60 });
    cast(a, { x: 4, y: 3 });
    beginRound(a.ctx);
    expect(only(a.events, 'damage').filter((e) => e.unit === foe.id && e.source === 'fire').map((e) => e.amount)).toEqual([7, 3]);
  });
});

describe('damage rules', () => {
  const strike = (source: Parameters<typeof clause>[1], setup: (a: ReturnType<typeof arena>, foe: ReturnType<ReturnType<typeof arena>['foe']>) => void, extra: Partial<Parameters<ReturnType<typeof arena>['foe']>[2]> = {}) => {
    const a = arena({ spells: [spell(clause('projectile', source))] });
    const foe = a.foe(5, 3, extra);
    setup(a, foe);
    cast(a, { x: 5, y: 3 });
    return only(a.events, 'damage').find((e) => e.unit === foe.id);
  };

  it('lightning +2 against Wet', () => {
    expect(strike('lightning', (a, f) => applyStatus(a.ctx, f, 'wet'))?.amount).toBe(10);
  });
  it('stone ×2 against Frozen, and the shatter consumes Frozen', () => {
    const a = arena({ spells: [spell(clause('projectile', 'stone'))] });
    const foe = a.foe(5, 3);
    applyStatus(a.ctx, foe, 'frozen');
    cast(a, { x: 5, y: 3 });
    expect(hpLost(a.events, foe)).toBe(14);
    expect(foe.statuses.frozen).toBeUndefined();
  });
  it('exposed +2', () => {
    expect(strike('fire', (a, f) => applyStatus(a.ctx, f, 'exposed'))?.amount).toBe(9);
  });
  it('resistance halves', () => {
    expect(strike('fire', () => undefined, { resist: ['fire'] })?.amount).toBe(3);
  });
  it('half cover −2, ignored from higher ground', () => {
    const covered = arena({ map: ['##########', '#...,....#', '##########'], spells: [EMBER_BOLT], at: { x: 1, y: 1 } });
    const foe = covered.foe(5, 1);
    cast(covered, { x: 5, y: 1 });
    expect(hpLost(covered.events, foe)).toBe(5);

    const high = arena({ map: ['##########', '#...,....#', '##########'], elevation: ['0000000000', '0100000000', '0000000000'], spells: [EMBER_BOLT], at: { x: 1, y: 1 } });
    const exposed = high.foe(5, 1);
    cast(high, { x: 5, y: 1 });
    expect(hpLost(high.events, exposed)).toBe(7);
  });
});

describe('displacement', () => {
  const east = { dx: 1, dy: 0 };

  it('deals 2 per tile not travelled when blocked by a wall', () => {
    const a = arena();
    const foe = a.foe(7, 3);
    pushUnit(a.ctx, foe, east, 3, 1);
    expect(foe.x).toBe(8);
    expect(hpLost(a.events, foe)).toBe(4);
  });

  it('hurts both bodies in a collision', () => {
    const a = arena();
    const moving = a.foe(3, 3);
    const standing = a.foe(5, 3);
    pushUnit(a.ctx, moving, east, 3, 1);
    expect(hpLost(a.events, moving)).toBe(4);
    expect(hpLost(a.events, standing)).toBe(4);
  });

  it('Staggered adds a tile and doubles collision, then is spent', () => {
    const a = arena();
    const foe = a.foe(6, 3);
    applyStatus(a.ctx, foe, 'staggered');
    pushUnit(a.ctx, foe, east, 2, 1);
    expect(hpLost(a.events, foe)).toBe(2 * 1 * 2);
    expect(foe.statuses.staggered).toBeUndefined();
  });

  it('Lifted doubles, Anchored subtracts one', () => {
    const a = arena();
    const lifted = a.foe(1, 1);
    applyStatus(a.ctx, lifted, 'lifted');
    pushUnit(a.ctx, lifted, east, 2, 1);
    expect(lifted.x).toBe(5);

    const anchored = a.foe(1, 5, { anchored: true });
    pushUnit(a.ctx, anchored, east, 2, 1);
    expect(anchored.x).toBe(2);
  });

  it('ice carries a pushed unit one tile further', () => {
    const a = arena();
    const foe = a.foe(2, 3);
    setGround(a.ctx, { x: 3, y: 3 }, 'ice', 3);
    pushUnit(a.ctx, foe, east, 1, 1);
    expect(foe.x).toBe(4);
  });

  it('falls off ledges for 2 per level', () => {
    const a = arena({ elevation: ['0000000000', '0000000000', '0000000000', '0033000000', '0000000000', '0000000000', '0000000000', '0000000000'] });
    const foe = a.foe(3, 3);
    pushUnit(a.ctx, foe, east, 1, 1);
    expect(only(a.events, 'fell')[0]).toMatchObject({ levels: 3, into: 'ledge' });
    expect(hpLost(a.events, foe)).toBe(6);
  });

  it('drops enemies into a chasm, while the Apostate and Anchored units cling on for 8', () => {
    const map = ['#######', '#..O..#', '#######'];
    const a = arena({ map, at: { x: 2, y: 1 } });
    const foe = a.foe(4, 1);
    pushUnit(a.ctx, foe, { dx: -1, dy: 0 }, 1, 1);
    beginRound(a.ctx);
    expect(foe.alive).toBe(false);

    pushUnit(a.ctx, a.me, east, 1, 1);
    expect(a.me.alive).toBe(true);
    expect(a.me.x).toBe(2);
    expect(hpLost(a.events, a.me)).toBe(8);
  });
});

describe('on death', () => {
  it('fires when a struck unit dies, and not otherwise', () => {
    const rites = spell(clause('projectile', 'fire'), [link('on_death', clause('zone', 'water', [], ['gentle', 'imprint']))]);
    const survive = arena({ spells: [rites] });
    survive.foe(4, 3);
    cast(survive, { x: 4, y: 3 });
    expect(pathsBegun(survive.events)).toEqual(['primary']);

    const die = arena({ spells: [rites] });
    die.foe(4, 3, { maxHp: 5 });
    cast(die, { x: 4, y: 3 });
    expect(pathsBegun(die.events)).toEqual(['primary', '0']);
    expect(tileAt(die.state.board, { x: 4, y: 3 })?.ground?.kind).toBe('puddle');
  });
});

describe('economy and Paradox', () => {
  it('spends AP and mana, adds instability to Flux, and sets cooldown', () => {
    const a = arena({ spells: [LEAPING_STORM_LANCE] });
    cast(a, { x: 4, y: 3 });
    expect({ ap: a.me.ap, mana: a.me.mana, flux: a.me.flux, cooldown: a.me.spells[0]!.cooldown }).toEqual({ ap: 1, mana: 8, flux: 5, cooldown: 1 });
  });

  it('adds repetition strain for each earlier cast of the same spell', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    a.me.ap = 10;
    cast(a, { x: 4, y: 3 });
    cast(a, { x: 4, y: 3 });
    cast(a, { x: 4, y: 3 });
    expect(only(a.events, 'cast.paid').map((e) => e.strain)).toEqual([0, 1, 2]);
    expect(a.me.flux).toBe(2 + 3 + 4);
  });

  it('prices Paradox at 10% per point over Composure', () => {
    const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS] });
    const plan = planCast(a.ctx, a.me.id, 's0', { x: 4, y: 3 });
    expect(plan.ok && plan.value.paradox).toBe(0.1);
    a.me.flux = 3;
    const riskier = planCast(a.ctx, a.me.id, 's0', { x: 4, y: 3 });
    expect(riskier.ok && riskier.value.paradox).toBe(0.4);
  });

  it('rolls Paradox deterministically per seed, at roughly the stated rate', () => {
    const roll = (seed: string) => {
      const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS], seed });
      a.me.flux = 5; // 5 + 11 = 16 → 60%
      castSpell(a.ctx, a.me.id, 's0', { x: 4, y: 3 });
      return only(a.events, 'paradox.rolled')[0]!.outcome;
    };
    expect(roll('fixed')).toBe(roll('fixed'));
    const outcomes = Array.from({ length: 200 }, (_, i) => roll(`seed-${i}`));
    const rate = outcomes.filter((o) => o !== 'none').length / outcomes.length;
    expect(rate).toBeGreaterThan(0.45);
    expect(rate).toBeLessThan(0.75);
  });

  it('fizzle: resources are spent and nothing resolves', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    const foe = a.foe(4, 3);
    castSpell(a.ctx, a.me.id, 's0', { x: 4, y: 3 }, { forceParadox: 'fizzle' });
    expect(a.me.mana).toBe(13);
    expect(hpLost(a.events, foe)).toBe(0);
  });

  it('surge: +50% potency and 3 damage to the caster', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    const foe = a.foe(4, 3);
    castSpell(a.ctx, a.me.id, 's0', { x: 4, y: 3 }, { forceParadox: 'surge' });
    expect(hpLost(a.events, foe)).toBe(10);
    expect(hpLost(a.events, a.me)).toBe(3);
  });

  it('wild: swaps the Source for another Common Source', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    a.foe(4, 3);
    castSpell(a.ctx, a.me.id, 's0', { x: 4, y: 3 }, { forceParadox: 'wild' });
    const source = only(a.events, 'clause.begun')[0]!.source;
    expect(source).not.toBe('fire');
    expect(['frost', 'lightning', 'stone', 'wind', 'water']).toContain(source);
  });

  it('misfire: the aim slips by one tile', () => {
    const a = arena({ spells: [spell(clause('zone', 'fire'))] });
    castSpell(a.ctx, a.me.id, 's0', { x: 5, y: 3 }, { forceParadox: 'misfire' });
    const created = only(a.events, 'persistent.created')[0]!;
    expect(Math.max(Math.abs(created.at.x - 5), Math.abs(created.at.y - 3))).toBe(1);
  });

  it('rejects illegal casts without spending anything', () => {
    const a = arena({ map: ['##########', '#.#......#', '##########'], spells: [spell(clause('zone', 'fire')), EMBER_BOLT], at: { x: 1, y: 1 } });
    expect(planCast(a.ctx, a.me.id, 's0', { x: 4, y: 1 })).toEqual({ ok: false, error: 'no_line_of_sight' });
    expect(planCast(a.ctx, a.me.id, 's1', { x: 8, y: 1 })).toEqual({ ok: false, error: 'out_of_reach' });
    a.me.mana = 1;
    expect(planCast(a.ctx, a.me.id, 's1', { x: 3, y: 1 })).toEqual({ ok: false, error: 'not_enough_mana' });
    applyStatus(a.ctx, a.me, 'frozen');
    expect(planCast(a.ctx, a.me.id, 's1', { x: 3, y: 1 })).toEqual({ ok: false, error: 'frozen' });
    expect(castSpell(a.ctx, a.me.id, 's1', { x: 3, y: 1 }).ok).toBe(false);
    expect(a.me.mana).toBe(1);
  });
});

describe('turns and movement', () => {
  it('refreshes AP, regenerates mana, ticks cooldowns and burns at turn start; vents Flux at turn end', () => {
    const a = arena({ spells: [LEAPING_STORM_LANCE] });
    cast(a, { x: 4, y: 3 });
    applyStatus(a.ctx, a.me, 'burning');
    endTurn(a.ctx, a.me);
    expect(a.me.flux).toBe(0);
    beginTurn(a.ctx, a.me);
    expect({ ap: a.me.ap, mana: a.me.mana, cooldown: a.me.spells[0]!.cooldown }).toEqual({ ap: 3, mana: 12, cooldown: 0 });
    expect(hpLost(a.events, a.me)).toBe(3);
  });

  it('stride: 1 AP for up to 3 tiles; not while Rooted', () => {
    const a = arena();
    expect(stride(a.ctx, a.me.id, [{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 4, y: 3 }]).ok).toBe(true);
    expect({ x: a.me.x, ap: a.me.ap }).toEqual({ x: 4, ap: 2 });
    expect(stride(a.ctx, a.me.id, [{ x: 5, y: 3 }, { x: 6, y: 3 }, { x: 7, y: 3 }, { x: 8, y: 3 }]).ok).toBe(false);
    applyStatus(a.ctx, a.me, 'rooted');
    expect(stride(a.ctx, a.me.id, [{ x: 5, y: 3 }])).toEqual({ ok: false, error: 'cannot_move' });
  });

  it('stride: ice slides you one tile further and ends the stride; rubble stops it', () => {
    const a = arena();
    setGround(a.ctx, { x: 2, y: 3 }, 'ice', 3);
    stride(a.ctx, a.me.id, [{ x: 2, y: 3 }, { x: 2, y: 4 }]);
    expect({ x: a.me.x, y: a.me.y }).toEqual({ x: 3, y: 3 });

    const b = arena();
    setGround(b.ctx, { x: 2, y: 3 }, 'rubble', null);
    stride(b.ctx, b.me.id, [{ x: 2, y: 3 }, { x: 3, y: 3 }]);
    expect(b.me.x).toBe(2);
  });
});

describe('showcase combinations', () => {
  it('Brine Surge then Leaping Storm Lance: a wet group conducts', () => {
    const a = arena({ spells: [BRINE_SURGE, LEAPING_STORM_LANCE] });
    a.me.ap = 4;
    const foes = [a.foe(3, 2), a.foe(3, 3), a.foe(3, 4)];
    cast(a, { x: 6, y: 3 }, 's0');
    a.mark();
    cast(a, { x: 6, y: 3 }, 's1');

    for (const foe of foes) expect(hpLost(a.since(), foe)).toBeGreaterThan(0);
    expect(only(a.since(), 'conducted').length).toBeGreaterThan(0);
    expect(only(a.since(), 'damage').some((e) => e.notes.includes('wet +2'))).toBe(true);
  });

  it('Flint Rampart stops a projectile cold', () => {
    const a = arena({ spells: [FLINT_RAMPART, EMBER_BOLT], at: { x: 1, y: 3 } });
    const foe = a.foe(6, 3);
    cast(a, { x: 3, y: 3 }, 's0');
    a.mark();
    cast(a, { x: 6, y: 3 }, 's1');
    expect(hpLost(a.since(), foe)).toBe(0);
    expect(only(a.since(), 'object.damaged')).toHaveLength(1);
  });
});

describe('determinism', () => {
  it('produces an identical event stream for the same seed, Paradox included', () => {
    const run = () => {
      const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS], seed: 'golden' });
      a.me.flux = 6;
      const target = a.foe(4, 3);
      applyStatus(a.ctx, target, 'frozen');
      a.foe(6, 3);
      castSpell(a.ctx, a.me.id, 's0', { x: 4, y: 3 });
      return JSON.stringify(a.events);
    };
    expect(run()).toBe(run());
  });
});
