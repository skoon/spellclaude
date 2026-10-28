import { describe, expect, it } from 'vitest';
import {
  beginReadingRoom,
  spellStatuses,
  encounterCast,
  encounterEndTurn,
  encounterInteract,
  encounterSteady,
  encounterStride,
  encounterStrike,
  type EncounterStep,
} from '../../src/api/encounter';
import { basicStrike, interact, redact, steady, tickRedactions } from '../../src/encounter/actions';
import { planIntents } from '../../src/encounter/ai';
import { hintsFor } from '../../src/encounter/hints';
import { beginTurn } from '../../src/resolution/round';
import type { TacticsEvent } from '../../src/tactics/events';
import { ARC, CHANNEL_TILES, FLOOD, REDACTION_RAY, addArchivistSentinel, addBoundTome, addInkling, addTideAcolyte } from '../../src/encounter/content';
import { checkOutcome, endPlayerTurn, reconcile, startEncounter } from '../../src/encounter/loop';
import { reachable } from '../../src/encounter/paths';
import type { EncounterState, Fixture } from '../../src/encounter/types';
import { BRINE_SURGE, EMBER_BOLT, SLICE_SPELLS, clause, type Incantation } from '../../src/grammar';
import { castSpell, planCast } from '../../src/resolution/cast';
import { pushUnit } from '../../src/resolution/engine';
import { key, tileAt } from '../../src/tactics/board';
import { applyStatus } from '../../src/tactics/statuses';
import { setGround } from '../../src/tactics/terrain';
import { arena, hpLost, only, type Arena } from './helpers';

function skirmish(a: Arena, fixtures: Fixture[] = []): EncounterState {
  return { id: 'test', name: 'Test', objective: 'Rout', goal: { kind: 'rout' }, tide: null, battle: a.state, player: a.me.id, intents: [], fixtures, phase: 'player', outcome: null };
}

const intentOf = (encounter: EncounterState, unitId: number) => encounter.intents.find((i) => i.unit === unitId);

describe('actions', () => {
  it('Basic Strike hits an adjacent unit for its strike value and costs 1 AP', () => {
    const a = arena({ at: { x: 2, y: 3 } });
    const foe = a.foe(3, 3);
    expect(basicStrike(a.ctx, a.me.id, foe).ok).toBe(true);
    expect(hpLost(a.events, foe)).toBe(2);
    expect(a.me.ap).toBe(2);
    expect(basicStrike(a.ctx, a.me.id, { x: 5, y: 3 })).toEqual({ ok: false, error: 'not_adjacent' });
  });

  it("halves a Basic Strike that lands on a warded front, but not one from behind", () => {
    const a = arena({ at: { x: 2, y: 3 } });
    const sentinel = addArchivistSentinel(a.state, { x: 3, y: 3 });
    basicStrike(a.ctx, a.me.id, sentinel);
    expect(hpLost(a.events, sentinel)).toBe(1);

    a.mark();
    sentinel.facing = { dx: 1, dy: 0 };
    basicStrike(a.ctx, a.me.id, sentinel);
    expect(hpLost(a.since(), sentinel)).toBe(2);
  });

  it('Steady sheds up to 3 Flux for 1 AP', () => {
    const a = arena();
    a.me.flux = 5;
    expect(steady(a.ctx, a.me.id)).toEqual({ ok: true, value: 3 });
    expect(a.me.flux).toBe(2);
    expect(a.me.ap).toBe(2);
  });

  it('the lever drains the water it controls, once', () => {
    const a = arena({ at: { x: 2, y: 2 } });
    const tiles = [{ x: 4, y: 3 }, { x: 5, y: 3 }];
    for (const t of tiles) setGround(a.ctx, t, 'puddle', null);
    setGround(a.ctx, { x: 6, y: 3 }, 'puddle', null);
    const encounter = skirmish(a, [{ id: 'lever', kind: 'lever', label: 'Lever', x: 3, y: 2, used: false, tiles }]);

    expect(interact(a.ctx, encounter, a.me.id, 'lever').ok).toBe(true);
    expect(tileAt(a.state.board, tiles[0]!)?.ground).toBeNull();
    expect(tileAt(a.state.board, tiles[1]!)?.ground).toBeNull();
    expect(tileAt(a.state.board, { x: 6, y: 3 })?.ground?.kind).toBe('puddle');
    expect(interact(a.ctx, encounter, a.me.id, 'lever')).toEqual({ ok: false, error: 'used' });
  });

  it('the brazier ignites flammable ground around it, and only from an adjacent tile', () => {
    const a = arena({ at: { x: 1, y: 1 } });
    setGround(a.ctx, { x: 4, y: 4 }, 'ink', null);
    setGround(a.ctx, { x: 6, y: 4 }, 'ink', null);
    const encounter = skirmish(a, [{ id: 'brazier', kind: 'brazier', label: 'Brazier', x: 3, y: 3, used: false, tiles: [] }]);

    expect(interact(a.ctx, encounter, a.me.id, 'brazier')).toEqual({ ok: false, error: 'not_adjacent' });
    a.me.x = 2;
    a.me.y = 2;
    expect(interact(a.ctx, encounter, a.me.id, 'brazier').ok).toBe(true);
    expect(tileAt(a.state.board, { x: 4, y: 4 })?.ground?.kind).toBe('flames');
    expect(tileAt(a.state.board, { x: 6, y: 4 })?.ground?.kind).toBe('ink');
  });

  it('Redact strikes out the Source of your most-cast spell until it lapses two ticks later', () => {
    const a = arena({ spells: [EMBER_BOLT, BRINE_SURGE], at: { x: 1, y: 3 } });
    const tome = addBoundTome(a.state, { x: 4, y: 3 });
    a.me.spells[1]!.casts = 2;

    expect(redact(a.ctx, tome.id, a.me.id).ok).toBe(true);
    expect(a.me.redactions).toEqual([{ family: 'source', id: 'water', remaining: 2, by: tome.id }]);
    expect(planCast(a.ctx, a.me.id, 's1', { x: 3, y: 3 })).toEqual({ ok: false, error: 'redacted' });
    expect(planCast(a.ctx, a.me.id, 's0', { x: 3, y: 3 }).ok).toBe(true);

    tickRedactions(a.ctx);
    expect(a.me.redactions).toHaveLength(1);
    tickRedactions(a.ctx);
    expect(a.me.redactions).toEqual([]);
    expect(only(a.events, 'redaction.lapsed')).toHaveLength(1);
  });

  it('Redact needs reach and sight', () => {
    const a = arena({ spells: [EMBER_BOLT], map: ['##########', '#....#...#', '##########'], at: { x: 1, y: 1 } });
    const tome = addBoundTome(a.state, { x: 7, y: 1 });
    expect(redact(a.ctx, tome.id, a.me.id)).toEqual({ ok: false, error: 'out_of_reach' });
  });

  it('an Inkling leaves an ink slick where it dies', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    const inkling = addInkling(a.state, { x: 4, y: 3 });
    castSpell(a.ctx, a.me.id, 's0', inkling, { forceParadox: 'none' });
    expect(inkling.alive).toBe(false);
    expect(tileAt(a.state.board, { x: 4, y: 3 })?.ground?.kind).toBe('ink');
  });
});

describe('paths', () => {
  it('finds shortest routes within 3 steps, around units, and climbs a 2-high ledge only by its stair', () => {
    const a = arena({
      map: ['#######', '#.....#', '#.....#', '#######'],
      elevation: ['       ', ' 00200 ', ' 00100 ', '       '],
      at: { x: 1, y: 1 },
    });
    a.foe(2, 2);
    const routes = reachable(a.state, a.me);
    expect(routes.get('3,1')).toEqual([{ x: 2, y: 1 }, { x: 3, y: 2 }, { x: 3, y: 1 }]);
    expect(routes.get('3,2')).toHaveLength(2);
    expect(routes.has('2,2')).toBe(false);
    expect(routes.get('4,1')).toHaveLength(3);
  });
});

describe('enemy planning', () => {
  it('Mindless: strikes when adjacent, otherwise closes in and strikes', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const near = addInkling(a.state, { x: 2, y: 3 });
    const far = addInkling(a.state, { x: 4, y: 3 });
    const intents = planIntents(a.state, []);
    expect(intents.find((i) => i.unit === near.id)).toMatchObject({ kind: 'basic', moveTo: null, target: { x: 1, y: 3 } });
    const approach = intents.find((i) => i.unit === far.id)!;
    expect(approach.kind).toBe('basic');
    expect(approach.moveTo).not.toBeNull();
    expect(Math.max(Math.abs(approach.moveTo!.x - 1), Math.abs(approach.moveTo!.y - 3))).toBe(1);
  });

  it('numbers intents in execution order and never sends two units to the same tile', () => {
    const a = arena({ at: { x: 1, y: 1 } });
    addInkling(a.state, { x: 4, y: 1 });
    addInkling(a.state, { x: 4, y: 2 });
    addInkling(a.state, { x: 4, y: 3 });
    const intents = planIntents(a.state, []);
    expect(intents.map((i) => i.order)).toEqual([1, 2, 3]);
    const destinations = intents.flatMap((i) => (i.moveTo ? [key(i.moveTo)] : []));
    expect(new Set(destinations).size).toBe(destinations.length);
  });

  it('Cunning: forecasts with the real resolver and refuses to fire a beam through its own ally', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const sentinel = addArchivistSentinel(a.state, { x: 5, y: 3 });
    sentinel.apMax = 2; // stand still: the only question is whether to shoot
    const ally = addTideAcolyte(a.state, { x: 3, y: 3 });
    ally.spells = [];
    expect(planIntents(a.state, []).find((i) => i.unit === sentinel.id)?.kind).not.toBe('strike');

    ally.x = 3;
    ally.y = 5;
    const clear = planIntents(a.state, []).find((i) => i.unit === sentinel.id)!;
    expect(clear).toMatchObject({ kind: 'strike', target: { x: 1, y: 3 }, estimatedDamage: 9 });
    expect(clear.affected).toContainEqual({ x: 1, y: 3 });
  });

  it('Cunning: an Acolyte sets up its partner — Flood first when lightning can follow', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const acolyte = addTideAcolyte(a.state, { x: 5, y: 3 });
    expect(planIntents(a.state, []).find((i) => i.unit === acolyte.id)).toMatchObject({ kind: 'strike', slot: 's0' });

    applyStatus(a.ctx, a.me, 'wet');
    const followUp = planIntents(a.state, []).find((i) => i.unit === acolyte.id)!;
    expect(followUp).toMatchObject({ kind: 'lock_on', slot: 's1', lockOn: a.me.id });
  });

  it('a Frozen unit plans nothing', () => {
    const a = arena();
    const inkling = addInkling(a.state, { x: 2, y: 3 });
    applyStatus(a.ctx, inkling, 'frozen');
    expect(planIntents(a.state, [])).toEqual([]);
  });

  it('keeps a channel that is already under way instead of replanning it', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    const tome = addBoundTome(a.state, { x: 4, y: 3 });
    const [first] = planIntents(a.state, []);
    expect(first).toMatchObject({ unit: tome.id, kind: 'redact' });
    const underway = { ...first!, channelStarted: true };
    expect(planIntents(a.state, [underway])[0]?.channelStarted).toBe(true);
  });

  it('enemy spells are ordinary incantations that validate and price like yours', () => {
    for (const spell of [FLOOD, ARC, REDACTION_RAY]) {
      const a = arena({ spells: [spell] });
      expect(planCast(a.ctx, a.me.id, 's0', { x: 3, y: 3 }).ok).toBe(true);
    }
  });
});

describe('interrupts', () => {
  function sentinelAimedAtMe() {
    const a = arena({ at: { x: 1, y: 3 } });
    const sentinel = addArchivistSentinel(a.state, { x: 5, y: 3 });
    sentinel.apMax = 2;
    const encounter = skirmish(a);
    encounter.intents = planIntents(a.state, []);
    return { a, sentinel, encounter };
  }

  it('killing the author cancels its intent', () => {
    const { a, sentinel, encounter } = sentinelAimedAtMe();
    sentinel.hp = 0;
    sentinel.alive = false;
    reconcile(a.ctx, encounter);
    expect(encounter.intents).toEqual([]);
    expect(only(a.events, 'intent.cancelled')[0]).toMatchObject({ reason: 'defeated' });
  });

  it('Frozen cancels', () => {
    const { a, sentinel, encounter } = sentinelAimedAtMe();
    applyStatus(a.ctx, sentinel, 'frozen');
    reconcile(a.ctx, encounter);
    expect(encounter.intents).toEqual([]);
  });

  it('Rooted and Shocked cancel the movement part but the attack still fires', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const inkling = addInkling(a.state, { x: 4, y: 3 });
    const encounter = skirmish(a);
    encounter.intents = planIntents(a.state, []);
    expect(intentOf(encounter, inkling.id)?.moveTo).not.toBeNull();

    applyStatus(a.ctx, inkling, 'rooted');
    reconcile(a.ctx, encounter);
    expect(intentOf(encounter, inkling.id)).toMatchObject({ kind: 'basic', moveTo: null, path: [] });
    expect(only(a.events, 'intent.changed')[0]).toMatchObject({ change: 'move_cancelled' });
  });

  it('a pure move that loses its movement becomes a wait', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const inkling = addInkling(a.state, { x: 7, y: 3 });
    const encounter = skirmish(a);
    encounter.intents = planIntents(a.state, []);
    expect(intentOf(encounter, inkling.id)?.kind).toBe('move');
    applyStatus(a.ctx, inkling, 'shocked');
    reconcile(a.ctx, encounter);
    expect(intentOf(encounter, inkling.id)?.kind).toBe('wait');
  });

  it('displacing a tile attacker redirects it: same tile, new line, redrawn forecast', () => {
    const { a, sentinel, encounter } = sentinelAimedAtMe();
    const before = intentOf(encounter, sentinel.id)!;
    expect(before.affected).toContainEqual({ x: 1, y: 3 });

    pushUnit(a.ctx, sentinel, { dx: 0, dy: 1 }, 2, null);
    reconcile(a.ctx, encounter);
    const after = intentOf(encounter, sentinel.id)!;
    expect(after.target).toEqual({ x: 1, y: 3 });
    expect(after.origin).toEqual({ x: sentinel.x, y: sentinel.y });
    expect(after.affected).not.toEqual(before.affected);
    expect(only(a.events, 'intent.changed')[0]).toMatchObject({ change: 'redirected' });
  });

  it('displacement, Shock or Lift breaks a channel', () => {
    for (const interrupt of ['push', 'shocked', 'lifted'] as const) {
      const a = arena({ spells: [EMBER_BOLT], at: { x: 1, y: 3 } });
      const tome = addBoundTome(a.state, { x: 4, y: 3 });
      const encounter = skirmish(a);
      encounter.intents = planIntents(a.state, []);
      if (interrupt === 'push') pushUnit(a.ctx, tome, { dx: 1, dy: 0 }, 1, null);
      else applyStatus(a.ctx, tome, interrupt);
      reconcile(a.ctx, encounter);
      expect(encounter.intents, interrupt).toEqual([]);
    }
  });
});

describe('the encounter loop', () => {
  it('a lock-on follows its target; stepping out of reach makes it lose you', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const acolyte = addTideAcolyte(a.state, { x: 3, y: 3 });
    acolyte.apMax = 1; // no approach: it must shoot from where it stands
    applyStatus(a.ctx, a.me, 'wet');
    const encounter = skirmish(a);
    encounter.intents = planIntents(a.state, []);
    expect(intentOf(encounter, acolyte.id)?.kind).toBe('lock_on');

    a.me.x = 2;
    a.me.y = 5;
    reconcile(a.ctx, encounter);
    expect(intentOf(encounter, acolyte.id)?.affected).toContainEqual({ x: 2, y: 5 });
    endPlayerTurn(a.ctx, encounter);
    expect(hpLost(a.events, a.me)).toBeGreaterThan(0);

    const b = arena({ at: { x: 1, y: 3 } });
    const other = addTideAcolyte(b.state, { x: 3, y: 3 });
    other.apMax = 1;
    applyStatus(b.ctx, b.me, 'wet');
    const escaped = skirmish(b);
    escaped.intents = planIntents(b.state, []);
    b.me.x = 8;
    b.me.y = 6;
    endPlayerTurn(b.ctx, escaped);
    expect(only(b.events, 'intent.executed').find((e) => e.intent.unit === other.id)?.outcome).toBe('lost_target');
  });

  it("a status an enemy applies lasts through your next turn: Shocked on their turn stops your Stride on yours", () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const acolyte = addTideAcolyte(a.state, { x: 3, y: 3 });
    acolyte.apMax = 1;
    applyStatus(a.ctx, a.me, 'wet');
    const encounter = skirmish(a);
    startEncounter(a.ctx, encounter);
    endPlayerTurn(a.ctx, encounter);
    expect(a.me.statuses.shocked).toBeDefined();
    expect(encounter.phase).toBe('player');
    expect(encounterStride(encounter, [{ x: 1, y: 4 }]).rejection).toBe('cannot_move');

    endPlayerTurn(a.ctx, encounter);
    expect(only(a.events, 'status.removed')).toContainEqual(expect.objectContaining({ unit: a.me.id, status: 'shocked', reason: 'expired' }));
  });

  it('a status you apply lasts through the enemy turn that follows', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const inkling = addInkling(a.state, { x: 2, y: 3 });
    const encounter = skirmish(a);
    startEncounter(a.ctx, encounter);
    applyStatus(a.ctx, inkling, 'rooted');
    endPlayerTurn(a.ctx, encounter);
    expect(only(a.events, 'status.removed').filter((e) => e.unit === inkling.id)).toContainEqual(expect.objectContaining({ status: 'rooted', reason: 'expired' }));
    expect(inkling.statuses.rooted).toBeUndefined();
  });

  it('a strike aimed at a tile misses a player who steps off it', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const inkling = addInkling(a.state, { x: 2, y: 3 });
    const encounter = skirmish(a);
    startEncounter(a.ctx, encounter);
    expect(intentOf(encounter, inkling.id)).toMatchObject({ kind: 'basic', target: { x: 1, y: 3 } });
    a.me.y = 1;
    a.mark();
    endPlayerTurn(a.ctx, encounter);
    expect(hpLost(a.since(), a.me)).toBe(0);
    expect(only(a.since(), 'struck')[0]).toMatchObject({ unit: inkling.id, target: null });
  });

  it('a channel begins on the enemy turn and lands on the next; killing the redactor frees the glyph', () => {
    const a = arena({ spells: [EMBER_BOLT], at: { x: 1, y: 3 } });
    const tome = addBoundTome(a.state, { x: 4, y: 3 });
    const encounter = skirmish(a);
    startEncounter(a.ctx, encounter);
    expect(intentOf(encounter, tome.id)).toMatchObject({ kind: 'redact', channelStarted: false });

    endPlayerTurn(a.ctx, encounter);
    expect(a.me.redactions).toEqual([]);
    expect(intentOf(encounter, tome.id)).toMatchObject({ kind: 'redact', channelStarted: true });
    expect(intentOf(encounter, tome.id)?.description).toContain('lands this turn');

    endPlayerTurn(a.ctx, encounter);
    expect(a.me.redactions).toEqual([{ family: 'source', id: 'fire', remaining: 2, by: tome.id }]);

    // With the glyph already struck out, it has nothing to channel and turns to fighting.
    expect(planIntents(a.state, []).find((i) => i.unit === tome.id)?.kind).not.toBe('redact');

    tome.hp = 0;
    tome.alive = false;
    reconcile(a.ctx, encounter);
    expect(a.me.redactions).toEqual([]);
  });

  it('Rout: the encounter ends in victory when the last hostile falls, and in defeat when you do', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    const inkling = addInkling(a.state, { x: 4, y: 3 });
    const encounter = skirmish(a);
    startEncounter(a.ctx, encounter);
    castSpell(a.ctx, a.me.id, 's0', inkling, { forceParadox: 'none' });
    expect(checkOutcome(a.ctx, encounter)).toBe(true);
    expect(encounter).toMatchObject({ outcome: 'victory', phase: 'over', intents: [] });
    expect(only(a.events, 'encounter.ended')).toHaveLength(1);

    const b = arena();
    addInkling(b.state, { x: 2, y: 3 });
    const lost = skirmish(b);
    b.me.hp = 2;
    startEncounter(b.ctx, lost);
    endPlayerTurn(b.ctx, lost);
    expect(lost).toMatchObject({ outcome: 'defeat', phase: 'over' });
  });
});

describe('api', () => {
  it('never mutates the state it is given, and refuses actions out of turn', () => {
    const start = beginReadingRoom(SLICE_SPELLS);
    const snapshot = JSON.stringify(start.state);
    const next = encounterSteady(start.state);
    expect(next.state).not.toBe(start.state);
    expect(JSON.stringify(start.state)).toBe(snapshot);

    const over = { ...start.state, phase: 'over' as const };
    expect(encounterStrike(over, { x: 3, y: 4 }).rejection).toBe('not_your_turn');
    expect(encounterEndTurn(over).rejection).toBe('not_your_turn');
  });

  it('returns the unchanged state and a reason when an action is refused', () => {
    const start = beginReadingRoom(SLICE_SPELLS);
    const refused = encounterCast(start.state, 's3', { x: 3, y: 5 });
    expect(refused.rejection).toBe('no_direction');
    expect(refused.state).toBe(start.state);
  });

  it('reports each spell as the action bar shows it: cost, live Paradox odds, and why it is unavailable', () => {
    let step = beginReadingRoom(SLICE_SPELLS);
    const [ember, , , lance, rime] = spellStatuses(step.state);
    expect(ember).toMatchObject({ name: 'Ember Bolt', unavailable: null });
    expect(lance).toMatchObject({ name: 'Leaping Storm Lance', unavailable: null });

    step = act(encounterCast(step.state, 's3', { x: 6, y: 7 }, { forceParadox: 'none' }));
    const after = spellStatuses(step.state);
    expect(after[3]?.unavailable).toBe('on_cooldown');
    expect(after[1]?.unavailable).toBe('not_enough_ap');
    expect(after[0]?.unavailable).toBeNull();
    // Rime Shard: instability 11 against Composure 10 is 10% at rest; the Lance's Flux pushes it higher.
    expect(rime!.paradox).toBeCloseTo(0.1);
    expect(after[4]!.paradox).toBeGreaterThan(rime!.paradox);
  });

  it('carries each spell’s incantation, so the action bar can draw its sigil', () => {
    const step = beginReadingRoom(SLICE_SPELLS);
    expect(spellStatuses(step.state).map((s) => s.incantation)).toEqual(SLICE_SPELLS);
  });

  it('is deterministic: the same seed and actions produce the same battle', () => {
    const play = () => {
      let step = beginReadingRoom(SLICE_SPELLS, 'same');
      step = encounterCast(step.state, 's0', { x: 6, y: 7 });
      step = encounterEndTurn(step.state);
      return JSON.stringify(step.state);
    };
    expect(play()).toBe(play());
  });
});

// ---------------------------------------------------------------------------
// Encounter 1 · The Reading Room Floods — the four design solutions
// (GAME_DESIGN.md §7). Each is a real line of play from the opening position.

const SENTINEL = 4;
const PLAYER = 1;

function walk(step: EncounterStep, to: string): EncounterStep {
  const me = step.state.battle.units.find((u) => u.id === step.state.player)!;
  const path = reachable(step.state.battle, me).get(to);
  if (!path) throw new Error(`No route to ${to}`);
  const next = encounterStride(step.state, path);
  if (next.rejection) throw new Error(`Stride to ${to} refused: ${next.rejection}`);
  return next;
}

function act(step: EncounterStep): EncounterStep {
  if (step.rejection) throw new Error(`Action refused: ${step.rejection}`);
  return step;
}

const castBy = (step: EncounterStep, caster: number) => {
  const causes = new Set(only(step.events, 'cast.begun').filter((e) => e.caster === caster).map((e) => e.cause));
  return only(step.events, 'damage').filter((e) => e.cause !== null && causes.has(e.cause));
};

describe('failure-driven hints', () => {
  const bouncing = { name: 'Ricochet', primary: clause('projectile', 'fire', ['bounce']), links: [] };
  function battle(spells: Incantation[], at = { x: 1, y: 3 }) {
    const a = arena({ spells, at });
    return { a, encounter: skirmish(a) };
  }
  const ids = (encounter: EncounterState, events: readonly TacticsEvent[]) => hintsFor(encounter, events).map((h) => h.id);

  it('your own spell hitting you names the spell and Selective', () => {
    const { a, encounter } = battle([bouncing], { x: 7, y: 3 });
    castSpell(a.ctx, a.me.id, 's0', { x: 8, y: 3 }, { forceParadox: 'none' });
    const hints = hintsFor(encounter, a.events);
    expect(hints.find((h) => h.id === 'self_hit')?.text).toBe('Your Ricochet hit you. Selective makes a spell pass through you and your allies.');
  });

  it('hitting an ally, halving fire on a Wet target, and a Paradox each get their own hint', () => {
    const { a, encounter } = battle([EMBER_BOLT]);
    a.ally(3, 3, { name: 'Reliquary' });
    castSpell(a.ctx, a.me.id, 's0', { x: 3, y: 3 }, { forceParadox: 'misfire' });
    expect(ids(encounter, a.events)).toEqual(expect.arrayContaining(['paradox']));

    const b = battle([EMBER_BOLT]);
    b.a.ally(3, 3, { name: 'Reliquary' });
    castSpell(b.a.ctx, b.a.me.id, 's0', { x: 3, y: 3 }, { forceParadox: 'none' });
    expect(hintsFor(b.encounter, b.a.events).find((h) => h.id === 'ally_hit')?.text).toMatch(/^Your Ember Bolt hit the Reliquary\./);

    const c = battle([EMBER_BOLT]);
    applyStatus(c.a.ctx, c.a.foe(4, 3), 'wet');
    castSpell(c.a.ctx, c.a.me.id, 's0', { x: 4, y: 3 }, { forceParadox: 'none' });
    expect(ids(c.encounter, c.a.events)).toContain('wet_fire');
  });

  it('a cast that touched nothing says so; one that did anything does not', () => {
    const { a, encounter } = battle([EMBER_BOLT]);
    castSpell(a.ctx, a.me.id, 's0', { x: 1, y: 6 }, { forceParadox: 'none' });
    expect(ids(encounter, a.events)).toEqual(['touched_nothing']);

    const b = battle([EMBER_BOLT]);
    b.a.foe(4, 3);
    castSpell(b.a.ctx, b.a.me.id, 's0', { x: 4, y: 3 }, { forceParadox: 'none' });
    expect(ids(b.encounter, b.a.events)).toEqual([]);
  });

  it('starting a turn in flames, and being redacted, are explained', () => {
    const { a, encounter } = battle([EMBER_BOLT]);
    setGround(a.ctx, { x: 1, y: 3 }, 'flames', 3);
    const tome = addBoundTome(a.state, { x: 4, y: 3 });
    beginTurn(a.ctx, a.me);
    redact(a.ctx, tome.id, a.me.id);
    expect(ids(encounter, a.events)).toEqual(expect.arrayContaining(['stood_in_it', 'redacted']));
  });
});

describe('Encounter 1 · The Reading Room Floods', () => {
  it('opens with the design threat: Acolytes flood and Arc, the Sentinel aims its Ray at a tile, Inklings rush', () => {
    const { state } = beginReadingRoom(SLICE_SPELLS);
    const kinds = state.intents.map((i) => [state.battle.units.find((u) => u.id === i.unit)!.name, i.kind]);
    expect(kinds).toContainEqual(['Tide Acolyte', 'strike']);
    expect(kinds).toContainEqual(['Tide Acolyte', 'lock_on']);
    expect(kinds).toContainEqual(['Archivist Sentinel', 'strike']);
    expect(kinds.filter(([name]) => name === 'Inkling')).toHaveLength(4);
    expect(state.intents.map((i) => i.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('Conduction: flood the floor, climb to the dry balcony, and Lance down into the circuit', () => {
    let step = walk(beginReadingRoom(SLICE_SPELLS), '6,3');
    step = walk(step, '6,2');
    step = act(encounterEndTurn(step.state));
    // A dry corner of the balcony, out of the Acolytes' Flood; surge the floor below.
    step = walk(step, '3,1');
    step = act(encounterCast(step.state, 's1', { x: 3, y: 5 }, { forceParadox: 'none' }));
    step = act(encounterEndTurn(step.state));

    const me = step.state.battle.units.find((u) => u.id === PLAYER)!;
    const hpBefore = me.hp;
    expect(tileAt(step.state.battle.board, me)).toMatchObject({ elevation: 2, ground: null });

    step = act(encounterCast(step.state, 's3', { x: 3, y: 2 }, { forceParadox: 'none' }));
    const lance = castBy(step, PLAYER);
    expect(new Set(lance.map((d) => d.unit)).size).toBeGreaterThanOrEqual(4);
    expect(lance.filter((d) => d.notes.includes('conducted')).length).toBeGreaterThanOrEqual(2);
    expect(lance.some((d) => d.unit === PLAYER)).toBe(false);
    expect(step.state.battle.units.find((u) => u.id === PLAYER)!.hp).toBe(hpBefore);
  });

  it('Redirection: Brine Surge the Sentinel sideways and its Ray re-paths through its own Acolyte', () => {
    let step = walk(beginReadingRoom(SLICE_SPELLS), '6,3');
    step = act(encounterEndTurn(step.state));
    expect(step.state.intents.find((i) => i.unit === SENTINEL)).toMatchObject({ kind: 'strike', moveTo: null, target: { x: 6, y: 3 } });

    step = walk(step, '8,1');
    step = act(encounterCast(step.state, 's1', { x: 8, y: 5 }, { forceParadox: 'none' }));
    expect(only(step.events, 'intent.changed')).toContainEqual(expect.objectContaining({ unit: SENTINEL, change: 'redirected' }));

    step = act(encounterEndTurn(step.state));
    const ray = castBy(step, SENTINEL);
    expect(ray.map((d) => d.unit)).toEqual([3]);
    expect(ray[0]?.amount).toBe(9);
  });

  it('Denial: tip the brazier into the ink and wall off the Ray with Flint Rampart', () => {
    let step = act(encounterInteract(beginReadingRoom(SLICE_SPELLS).state, 'brazier'));
    step = act(encounterCast(step.state, 's2', { x: 5, y: 5 }, { forceParadox: 'none' }));
    const ray = step.state.intents.find((i) => i.unit === SENTINEL)!;
    expect(ray.affected).not.toContainEqual({ x: 3, y: 5 });
    expect(ray.estimatedDamage).toBe(0);

    step = act(encounterEndTurn(step.state));
    expect(castBy(step, SENTINEL).filter((d) => d.unit === PLAYER)).toEqual([]);
    const burned = only(step.events, 'damage').filter((d) => d.source === 'fire' && d.notes.includes('flames'));
    expect(burned.length).toBeGreaterThanOrEqual(1);
    const died = only(step.events, 'died').map((d) => d.unit);
    expect(died.some((id) => burned.some((b) => b.unit === id))).toBe(true);
  });

  it('Objective shortcut: pull the sluice lever and the channel drains', () => {
    let step = walk(beginReadingRoom(SLICE_SPELLS), '6,3');
    step = walk(step, '6,2');
    step = act(encounterInteract(step.state, 'lever'));
    for (const at of CHANNEL_TILES) expect(tileAt(step.state.battle.board, at)?.ground).toBeNull();

    step = act(encounterEndTurn(step.state));
    const me = step.state.battle.units.find((u) => u.id === PLAYER)!;
    expect(me.hp).toBe(me.maxHp);
    expect(me.statuses.wet).toBeUndefined();
  });
});
