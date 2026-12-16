import { describe, expect, it } from 'vitest';
import type { Glyph } from '../../src/api/editor';
import { blankIncantation } from '../../src/api/editor';
import { Rng } from '../../src/core/rng';
import { redact } from '../../src/encounter/actions';
import { planIntents } from '../../src/encounter/ai';
import { addDrownedLexicon, addInkling } from '../../src/encounter/content';
import { checkOutcome, endPlayerTurn, startEncounter } from '../../src/encounter/loop';
import { raiseTide } from '../../src/encounter/tide';
import type { EncounterState } from '../../src/encounter/types';
import { CHAMBERS, DROWNED_NAVE, fillChamber, validateEncounter } from '../../src/expedition/chambers';
import { INSIGHT, newProfile, record, recordEvents } from '../../src/expedition/codex';
import { DISCIPLINES, DISCOVERIES, droppableGlyphs, isRare } from '../../src/expedition/content';
import { ROSTER, buildEncounter, drawSquad, threatBudget, type RosterId } from '../../src/expedition/encounters';
import { SATCHEL_LIMIT, checkMarginNote, checkRewrite, glyphsOf, ownedGlyphs, subtract } from '../../src/expedition/inventory';
import { FOLIO_LAYERS, allPaths, choices, entryNode, generateMap, validateMap } from '../../src/expedition/map';
import { postMortem } from '../../src/expedition/postmortem';
import { rollLoot } from '../../src/expedition/rewards';
import { restoreProfile, restoreRun, serializeProfile, serializeRun } from '../../src/expedition/save';
import {
  chooseDiscovery,
  dismantleGlyph,
  encounterAction,
  enterNode,
  leaveScriptorium,
  newSession,
  restAtScriptorium,
  reviseSpell,
  rewriteGrimoire,
  skipMarginNote,
  startExpedition,
  setFullGrammar,
  takeLoot,
  leaveMerchant,
  chooseCache,
  unlockDiscipline,
} from '../../src/expedition/session';
import { SCHEMA_VERSION, type MapNode, type Session } from '../../src/expedition/types';
import { ARENA_LESSON, FEATURES, OPENING_LESSON, SCRIPTORIUM_LESSON, TUTORIAL_KIT, visibleFeatures } from '../../src/expedition/apprentice';
import { BEHIND_THE_STACKS, OPENING_FIGHTS, SMOULDERING_CARREL } from '../../src/expedition/scripted';
import { previewCast } from '../../src/api/preview';
import { encounterCast, encounterEndTurn } from '../../src/api/encounter';
import { BRINE_SURGE, CONDUCTIVE_STACKS, EMBER_BOLT, LEAPING_STORM_LANCE, clause, describeLaw, priceIncantation, priceUnderLaw } from '../../src/grammar';
import { createArena } from '../../src/api/arena';
import { castSpell, planCast } from '../../src/resolution/cast';
import { tileAt } from '../../src/tactics/board';
import { applyStatus } from '../../src/tactics/statuses';
import { arena, only } from './helpers';
import { makeCtx } from '../../src/tactics/context';
import { playExpedition, varied } from './bot';

const g = (family: Glyph['family'], id: string): Glyph => ({ family, id }) as Glyph;
const node = (kind: MapNode['kind'], layer = 2, id = `${layer}-0`): MapNode => ({ id, layer, column: 0, kind, next: [] });
/** A returning player's profile: the standard kit and flow, no tutorial. */
const veteran = (): Session => ({ ...newSession(), profile: { ...newProfile(), runs: 1 } });
const hearth = (): Session => startExpedition(veteran(), 'hearthwright', 'test-run').session;
const withStage = (session: Session, stage: NonNullable<Session['run']>['stage']): Session => {
  const next = structuredClone(session);
  next.run!.stage = stage;
  return next;
};

describe('glyph inventory', () => {
  it('counts every glyph a spell is written with, including triggers in linked clauses', () => {
    expect(glyphsOf(EMBER_BOLT)).toEqual([g('source', 'fire'), g('form', 'projectile')]);
    expect(glyphsOf(LEAPING_STORM_LANCE)).toHaveLength(3);
    const linked = { name: null, primary: clause('projectile', 'frost'), links: [{ trigger: 'on_impact' as const, delay: null, condition: null, clause: clause('zone', 'frost', [], ['gentle']), links: [] }] };
    expect(glyphsOf(linked).map((x) => x.id).sort()).toEqual(['frost', 'frost', 'gentle', 'on_impact', 'projectile', 'zone']);
  });

  it('a rewrite may use any glyph you own, returns what it frees to the Satchel, and refuses glyphs you do not have', () => {
    const before = [EMBER_BOLT, blankIncantation()];
    const satchel = [g('source', 'water')];
    const water = checkRewrite(satchel, before, [{ ...EMBER_BOLT, primary: clause('projectile', 'water') }, blankIncantation()]);
    expect(water.ok && water.value.satchel).toEqual([g('source', 'fire')]);
    const stolen = checkRewrite(satchel, before, [{ ...EMBER_BOLT, primary: clause('projectile', 'lightning') }, blankIncantation()]);
    expect(stolen).toEqual({ ok: false, error: 'missing_glyphs' });
    expect(checkRewrite(satchel, before, [EMBER_BOLT])).toEqual({ ok: false, error: 'slot_count' });
  });

  it('a rewrite that would overfill the Satchel is refused', () => {
    const satchel = Array.from({ length: SATCHEL_LIMIT - 1 }, () => g('inflection', 'far'));
    const result = checkRewrite(satchel, [EMBER_BOLT], [blankIncantation()]);
    expect(result).toEqual({ ok: false, error: 'satchel_full' });
  });

  it('a Margin Note allows one glyph swapped, added or removed in one spell — and a free rename', () => {
    const satchel = [g('source', 'water'), g('inflection', 'far')];
    const before = [EMBER_BOLT, BRINE_SURGE];
    const swap = [{ ...EMBER_BOLT, primary: clause('projectile', 'water') }, BRINE_SURGE];
    expect(checkMarginNote(satchel, before, swap).ok).toBe(true);
    const add = [{ ...EMBER_BOLT, primary: clause('projectile', 'fire', [], ['far']) }, { ...BRINE_SURGE, name: 'Wash' }];
    expect(checkMarginNote(satchel, before, add).ok).toBe(true);
    const two = [{ ...EMBER_BOLT, primary: clause('projectile', 'water', [], ['far']) }, BRINE_SURGE];
    expect(checkMarginNote(satchel, before, two)).toEqual({ ok: false, error: 'too_many_changes' });
    const both = [{ ...EMBER_BOLT, primary: clause('projectile', 'water') }, { ...BRINE_SURGE, primary: clause('wave', 'water', [], ['imprint', 'far']) }];
    expect(checkMarginNote(satchel, before, both)).toEqual({ ok: false, error: 'too_many_changes' });
  });

  it('never creates or destroys a glyph: what you own is conserved by any accepted rewrite', () => {
    const satchel = [g('source', 'water'), g('form', 'wave')];
    const before = [EMBER_BOLT, blankIncantation()];
    const after = [blankIncantation(), { name: null, primary: clause('wave', 'water'), links: [] }];
    const result = checkRewrite(satchel, before, after);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const was = ownedGlyphs(satchel, before);
    const now = ownedGlyphs(result.value.satchel, after);
    expect(subtract(was, now)).toEqual([]);
    expect(subtract(now, was)).toEqual([]);
  });
});

describe('the Folio map', () => {
  it('always has eleven layers from one entry fight to one Warden, and obeys every path rule across many seeds', () => {
    for (let i = 0; i < 200; i++) {
      const map = generateMap(`map-${i}`);
      expect(validateMap(map), `seed map-${i}`).toEqual([]);
      expect(map.nodes.filter((n) => n.layer === 0).map((n) => n.kind)).toEqual(['skirmish']);
      expect(map.nodes.filter((n) => n.layer === FOLIO_LAYERS - 1).map((n) => n.kind)).toEqual(['warden']);
      expect(map.nodes.some((n) => n.kind === 'elite' && n.layer === 1)).toBe(false);
    }
  });

  it('is the same map for the same seed', () => {
    expect(generateMap('same')).toEqual(generateMap('same'));
    expect(generateMap('same')).not.toEqual(generateMap('different'));
  });

  it('the validator names each broken rule', () => {
    const map = generateMap('broken');
    const path = allPaths(map)[0]!;
    for (const n of path) if (n.kind === 'scriptorium') n.kind = 'skirmish';
    path[1]!.kind = 'elite';
    const problems = validateMap(map);
    expect(problems.some((p) => p.includes('Elite on layer 1'))).toBe(true);
    expect(problems.some((p) => p.includes('without a Scriptorium'))).toBe(true);
  });

  it('offers the entry first, then whatever your node leads to', () => {
    const map = generateMap('choices');
    expect(choices(map, null)).toEqual([entryNode(map)]);
    expect(choices(map, entryNode(map).id).map((n) => n.id)).toEqual(entryNode(map).next);
  });
});

describe('chambers and squads', () => {
  it('every template fills into a legal board and assembles into valid fights', () => {
    for (const template of CHAMBERS) {
      const chamber = fillChamber(template, 'fill');
      expect(chamber.rows.every((row) => row.length === template.rows[0]!.length)).toBe(true);
      expect(chamber.rows.join('')).not.toMatch(/[Pecfw1-4L]/);
      expect(chamber.enemySpawns.length).toBeGreaterThanOrEqual(6);
    }
    for (let i = 0; i < 60; i++) {
      const encounter = buildEncounter({ node: node(i % 3 === 0 ? 'elite' : 'skirmish', 2 + (i % 4)), seed: `chamber-${i}`, grimoire: [EMBER_BOLT], hp: 30, maxHp: 30 });
      expect(validateEncounter(encounter), `chamber-${i}`).toEqual([]);
    }
  });

  it('the validator rejects an enemy too close, a board with nothing to use, and a room with no cover', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    addInkling(a.state, { x: 3, y: 3 });
    const encounter: EncounterState = { id: 't', name: 't', objective: '', goal: { kind: 'rout' }, tide: null, battle: a.state, player: a.me.id, intents: [], fixtures: [], phase: 'player', outcome: null };
    const problems = validateEncounter(encounter);
    expect(problems).toContain('Inkling starts within 4 tiles');
    expect(problems).toContain('no cover within one Stride of the spawn');
    expect(problems).toContain('only 0 environmental features');
  });

  it('squads spend the threat budget and respect caps; an Elite brings a leader', () => {
    expect(threatBudget(0, false)).toBe(6);
    expect(threatBudget(5, true)).toBe(24);
    for (let i = 0; i < 100; i++) {
      const elite = i % 2 === 0;
      const budget = threatBudget(i % 6, elite);
      const squad = drawSquad(new Rng(`squad-${i}`), budget, elite, 7);
      expect(squad.reduce((sum, id) => sum + ROSTER[id].cost, 0)).toBeLessThanOrEqual(budget);
      expect(squad.length).toBeLessThanOrEqual(7);
      expect(squad.filter((id) => id === 'sentinel').length).toBeLessThanOrEqual(2);
      if (elite) expect(['sentinel', 'tome']).toContain(squad[0] as RosterId);
    }
  });

  it('carries your HP in and leaves unwritten slots out of the fight', () => {
    const encounter = buildEncounter({ node: node('skirmish'), seed: 'hp', grimoire: [EMBER_BOLT, blankIncantation()], hp: 17, maxHp: 30 });
    const me = encounter.battle.units.find((u) => u.id === encounter.player)!;
    expect(me.hp).toBe(17);
    expect(me.spells).toHaveLength(1);
  });

  it('the Warden fights in the Drowned Nave with a rising tide and a lever that drains it', () => {
    const encounter = buildEncounter({ node: node('warden', 6), seed: 'warden', grimoire: [EMBER_BOLT], hp: 30, maxHp: 30 });
    expect(encounter.name).toBe(DROWNED_NAVE.name);
    expect(encounter.battle.units.some((u) => u.name === 'Drowned Lexicon')).toBe(true);
    expect(encounter.tide).toEqual({ every: 2, nextRound: 2, rows: [8, 7, 6, 5, 4] });
    const lever = encounter.fixtures.find((f) => f.kind === 'lever')!;
    expect(lever.tiles.some((t) => t.y === 8)).toBe(true);
  });
});

describe('the Regional Law', () => {
  const lightningWater = { name: null, primary: clause('projectile', 'lightning'), links: [{ trigger: 'on_impact' as const, delay: null, condition: null, clause: clause('zone', 'water', [], ['gentle']), links: [] }] };

  it('Conductive Stacks: a spell using Water costs 1 less, a spell using Fire 1 more, once per spell', () => {
    expect(priceUnderLaw(BRINE_SURGE, CONDUCTIVE_STACKS).mana).toBe(priceIncantation(BRINE_SURGE).mana - 1);
    expect(priceUnderLaw(EMBER_BOLT, CONDUCTIVE_STACKS).mana).toBe(priceIncantation(EMBER_BOLT).mana + 1);
    expect(priceUnderLaw(lightningWater, CONDUCTIVE_STACKS).mana).toBe(priceIncantation(lightningWater).mana - 1);
    const twoWaters = { ...lightningWater, primary: clause('projectile', 'water') };
    expect(priceUnderLaw(twoWaters, CONDUCTIVE_STACKS).mana).toBe(Math.max(1, priceIncantation(twoWaters).mana - 1));
    expect(priceUnderLaw(LEAPING_STORM_LANCE, CONDUCTIVE_STACKS)).toEqual(priceIncantation(LEAPING_STORM_LANCE));
  });

  it('shows as its own cost row, never takes a spell below 1 mana, and keeps the rows adding up', () => {
    const cheap = { name: null, primary: clause('projectile', 'water', [], ['efficient']), links: [] };
    const price = priceUnderLaw(cheap, CONDUCTIVE_STACKS);
    expect(price.mana).toBe(1);
    expect(price.rows.some((r) => r.label === 'Conductive Stacks: Water')).toBe(true);
    expect(price.rows.reduce((sum, r) => sum + r.mana, 0)).toBe(price.mana);
  });

  it('holds in Archive fights and is what a cast actually spends; the Testing Arena has no law', () => {
    const encounter = buildEncounter({ node: node('skirmish'), seed: 'law', grimoire: [EMBER_BOLT], hp: 30, maxHp: 30 });
    expect(encounter.battle.law).toBe(CONDUCTIVE_STACKS);
    const a = arena({ spells: [EMBER_BOLT] });
    a.state.law = CONDUCTIVE_STACKS;
    a.foe(5, 3);
    castSpell(a.ctx, a.me.id, 's0', { x: 5, y: 3 }, { forceParadox: 'none' });
    expect(only(a.events, 'cast.paid')[0]?.mana).toBe(priceIncantation(EMBER_BOLT).mana + 1);
    expect(createArena('cluster', EMBER_BOLT).law).toBeNull();
    expect(describeLaw(CONDUCTIVE_STACKS)).toBe('Conductive Stacks: Water spells cost 1 less mana; Fire spells cost 1 more mana.');
  });
});

describe('goals', () => {
  function fight(goal: EncounterState['goal']) {
    const a = arena({ at: { x: 1, y: 3 } });
    const foe = addInkling(a.state, { x: 7, y: 3 });
    const encounter: EncounterState = { id: 't', name: 't', objective: '', goal, tide: null, battle: a.state, player: a.me.id, intents: [], fixtures: [], phase: 'player', outcome: null };
    return { a, foe, encounter };
  }

  it('Survive: holding out to the end of the last round wins, even with enemies standing', () => {
    const { a, encounter } = fight({ kind: 'survive', rounds: 2 });
    startEncounter(a.ctx, encounter);
    endPlayerTurn(a.ctx, encounter);
    expect(encounter.outcome).toBeNull();
    endPlayerTurn(a.ctx, encounter);
    expect(encounter.outcome).toBe('victory');
    expect(only(a.events, 'encounter.ended')[0]?.reason).toBe('You held out for 2 rounds.');
  });

  it("Protect: the ward shares your turn, so it burns and its statuses run out like anyone else's", () => {
    const { a, encounter } = fight({ kind: 'rout' });
    const ward = a.ally(4, 1, { name: 'Reliquary', apMax: 0 });
    encounter.goal = { kind: 'protect', ward: ward.id };
    startEncounter(a.ctx, encounter);
    applyStatus(a.ctx, ward, 'burning');
    a.mark();
    endPlayerTurn(a.ctx, encounter);
    expect(only(a.since(), 'damage').filter((d) => d.unit === ward.id && d.notes.includes('burning'))).toHaveLength(1);
  });

  it('Protect: losing the ward loses the fight', () => {
    const { a, encounter } = fight({ kind: 'rout' });
    const ward = a.ally(4, 1, { name: 'Reliquary' });
    encounter.goal = { kind: 'protect', ward: ward.id };
    ward.hp = 0;
    ward.alive = false;
    expect(checkOutcome(a.ctx, encounter)).toBe(true);
    expect(encounter.outcome).toBe('defeat');
    expect(only(a.events, 'encounter.ended')[0]?.reason).toBe('The Reliquary is destroyed.');
  });
});

describe('the tide', () => {
  it('floods one row at a time on its clock, leaving raised ground dry', () => {
    const a = arena({ map: ['######', '#....#', '#....#', '#....#', '######'], elevation: ['      ', '      ', '      ', ' 1    ', '      '] });
    const encounter: EncounterState = { id: 't', name: 't', objective: '', goal: { kind: 'rout' }, tide: { every: 2, nextRound: 2, rows: [3, 2] }, battle: a.state, player: a.me.id, intents: [], fixtures: [], phase: 'player', outcome: null };
    raiseTide(a.ctx, encounter);
    expect(tileAt(a.state.board, { x: 2, y: 3 })?.ground).toBeNull();

    a.state.round = 2;
    raiseTide(a.ctx, encounter);
    expect(tileAt(a.state.board, { x: 2, y: 3 })?.ground?.kind).toBe('puddle');
    expect(tileAt(a.state.board, { x: 1, y: 3 })?.ground).toBeNull();
    expect(encounter.tide).toMatchObject({ nextRound: 4, rows: [2] });
    expect(only(a.events, 'tide.rose')).toEqual([{ kind: 'tide.rose', row: 3, nextRound: 4 }]);

    a.state.round = 4;
    raiseTide(a.ctx, encounter);
    expect(only(a.events, 'tide.rose')[1]).toEqual({ kind: 'tide.rose', row: 2, nextRound: null });
  });
});

describe('the Drowned Lexicon', () => {
  it('redacts every Behavior at once: spells with one are blocked, spells without are not', () => {
    const a = arena({ spells: [LEAPING_STORM_LANCE, EMBER_BOLT], at: { x: 1, y: 3 } });
    const lexicon = addDrownedLexicon(a.state, { x: 5, y: 3 });
    expect(redact(a.ctx, lexicon.id, a.me.id).ok).toBe(true);
    expect(a.me.redactions).toEqual([{ family: 'behavior', id: '*', remaining: 2, by: lexicon.id }]);
    expect(planCast(a.ctx, a.me.id, 's0', { x: 3, y: 3 })).toEqual({ ok: false, error: 'redacted' });
    expect(planCast(a.ctx, a.me.id, 's1', { x: 3, y: 3 }).ok).toBe(true);
    expect(only(a.events, 'redacted')[0]?.glyph).toBe('every behavior');
  });

  it('only plans a redaction when you have a Behavior to lose', () => {
    const a = arena({ spells: [EMBER_BOLT], at: { x: 1, y: 3 } });
    const lexicon = addDrownedLexicon(a.state, { x: 5, y: 3 });
    expect(planIntents(a.state, []).find((i) => i.unit === lexicon.id)?.kind).not.toBe('redact');
  });
});

describe('loot', () => {
  it('pays per §4.1, only in glyphs the slice can simulate, and the same for the same seed', () => {
    for (let i = 0; i < 50; i++) {
      const skirmish = rollLoot(`loot-${i}`, node('skirmish'));
      expect(skirmish.ink).toBeGreaterThanOrEqual(8);
      expect(skirmish.ink).toBeLessThanOrEqual(12);
      expect(skirmish.glyphs.length).toBeGreaterThanOrEqual(1);
      expect(skirmish.glyphs.length).toBeLessThanOrEqual(2);
      const elite = rollLoot(`loot-${i}`, node('elite', 3));
      expect(elite.ink).toBe(20);
      expect(isRare(elite.glyphs[0]!)).toBe(true);
      const droppable = droppableGlyphs().map((x) => `${x.family}:${x.id}`);
      for (const glyph of [...skirmish.glyphs, ...elite.glyphs]) expect(droppable).toContain(`${glyph.family}:${glyph.id}`);
    }
    expect(rollLoot('same', node('skirmish'))).toEqual(rollLoot('same', node('skirmish')));
  });
});

describe('the Codex', () => {
  it('pays Insight once per new record: 1 a reaction or glyph, 2 an enemy', () => {
    const session = hearth();
    const profile = newProfile();
    const run = session.run!;
    expect(record(profile, run, 'enemies', 'Inkling')).toBe(true);
    expect(record(profile, run, 'enemies', 'Inkling')).toBe(false);
    expect(record(profile, run, 'reactions', 'fire:ink:ignite')).toBe(true);
    expect(profile.insight).toBe(INSIGHT.enemy + INSIGHT.reaction);
    expect(run.recorded.enemies).toContain('Inkling');
  });

  it('records reactions from what happens in a fight, whoever caused them', () => {
    const a = arena({ spells: [EMBER_BOLT], at: { x: 1, y: 3 } });
    a.state.board.tiles[3 * a.state.board.width + 4]!.ground = { kind: 'oil', remaining: null, source: null, potency: 0, restores: null };
    a.foe(4, 3);
    castSpell(a.ctx, a.me.id, 's0', { x: 4, y: 3 }, { forceParadox: 'none' });
    const session = hearth();
    const profile = newProfile();
    recordEvents(profile, session.run!, a.events);
    expect(profile.codex.reactions).toContain('fire:oil:ignite');
  });
});

describe('the Post-Mortem', () => {
  it('a death by spell: the whole cast from begin to end, its caster, and the note about them', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const lexicon = addDrownedLexicon(a.state, { x: 4, y: 3 });
    a.me.hp = 1;
    castSpell(a.ctx, lexicon.id, 's1', { x: 1, y: 3 }, { forceParadox: 'none' });
    const encounter: EncounterState = { id: 't', name: 'The Drowned Nave', objective: '', goal: { kind: 'rout' }, tide: null, battle: a.state, player: a.me.id, intents: [], fixtures: [], phase: 'over', outcome: 'defeat' };
    const pm = postMortem(encounter, a.events);
    expect(pm.killer).toBe('Drowned Lexicon');
    expect(pm.cause).toBe("Drowned Lexicon's Index Beam killed you.");
    expect(pm.chain[0]?.kind).toBe('cast.begun');
    expect(pm.chain[pm.chain.length - 1]?.kind).toBe('cast.completed');
    expect(pm.note).toMatch(/tide/);
  });

  it('a death by Basic Strike names the striker', () => {
    const a = arena({ at: { x: 1, y: 3 } });
    const inkling = addInkling(a.state, { x: 2, y: 3 });
    a.me.hp = 1;
    const encounter: EncounterState = { id: 't', name: 'x', objective: '', goal: { kind: 'rout' }, tide: null, battle: a.state, player: a.me.id, intents: [], fixtures: [], phase: 'player', outcome: null };
    startEncounter(a.ctx, encounter);
    a.mark();
    endPlayerTurn(a.ctx, encounter);
    const pm = postMortem(encounter, a.since());
    expect(pm.killer).toBe('Inkling');
    expect(pm.cause).toBe('Inkling struck you down.');
    expect(pm.note).toMatch(/Inklings/);
    expect(inkling.alive).toBe(true);
  });
});

describe('the expedition', () => {
  it('starts with the Discipline kit: its spells in a four-slot grimoire, its loose glyphs, 30 HP, all recorded', () => {
    const { session, rejection } = startExpedition(veteran(), 'hearthwright', 'kit');
    expect(rejection).toBeNull();
    const run = session.run!;
    expect(run.grimoire).toHaveLength(4);
    expect(run.grimoire.filter((s) => glyphsOf(s).length > 0)).toHaveLength(3);
    expect(run.satchel).toEqual(DISCIPLINES.hearthwright.loose);
    expect(run.hp).toBe(30);
    expect(run.stage).toEqual({ kind: 'map' });
    expect(session.profile.runs).toBe(2);
    expect(session.profile.codex.glyphs).toContain('source:fire');
    // Known from the start, not discovered: no Insight for the kit.
    expect(session.profile.insight).toBe(0);
    expect(run.recorded.glyphs).toEqual([]);
  });

  it('keeps Tidebinder locked until it is bought with Insight', () => {
    expect(startExpedition(newSession(), 'tidebinder', 'x').rejection).toBe('locked');
    expect(unlockDiscipline(newSession(), 'tidebinder').rejection).toBe('not_enough_insight');
    const rich = { ...newSession(), profile: { ...newProfile(), insight: 12 } };
    const bought = unlockDiscipline(rich, 'tidebinder');
    expect(bought.session.profile.disciplines).toContain('tidebinder');
    expect(bought.session.profile.insight).toBe(2);
    expect(startExpedition(bought.session, 'tidebinder', 'x').rejection).toBeNull();
  });

  it('only walks to reachable nodes, and a fight records the enemies you meet', () => {
    const session = hearth();
    const far = session.run!.map.nodes.find((n) => n.layer === 3)!;
    expect(enterNode(session, far.id).rejection).toBe('not_reachable');
    const entered = enterNode(session, entryNode(session.run!.map).id);
    expect(entered.rejection).toBeNull();
    expect(entered.session.run!.stage.kind).toBe('encounter');
    expect(entered.session.run!.encounter?.phase).toBe('player');
    expect(entered.session.profile.codex.enemies.length).toBeGreaterThan(0);
    expect(session.run!.stage.kind).toBe('map');
  });

  it('refuses actions from the wrong screen, and leaves the session untouched when it does', () => {
    const session = hearth();
    const refused = restAtScriptorium(session);
    expect(refused.rejection).toBe('wrong_stage');
    expect(refused.session).toBe(session);
    expect(encounterAction(session, { kind: 'end_turn' }).rejection).toBe('wrong_stage');
  });

  it('a won fight pays loot, then offers a Margin Note, then returns to the map', () => {
    let session = withStage(hearth(), { kind: 'loot', node: '0-0', ink: 10, glyphs: [g('behavior', 'chain')], then: 'margin_note', bounty: [] });
    session = takeLoot(session).session;
    expect(session.run!.ink).toBe(10);
    expect(session.run!.satchel).toContainEqual(g('behavior', 'chain'));
    expect(session.run!.stage).toEqual({ kind: 'margin_note' });

    const grimoire = structuredClone(session.run!.grimoire);
    grimoire[0] = { ...grimoire[0]!, primary: clause('projectile', 'water') };
    const revised = reviseSpell(session, grimoire);
    expect(revised.rejection).toBeNull();
    expect(revised.session.run!.satchel).toContainEqual(g('source', 'fire'));
    expect(revised.session.run!.stage).toEqual({ kind: 'map' });
    expect(skipMarginNote(session).session.run!.stage).toEqual({ kind: 'map' });
  });

  it('a Satchel past twelve must be dismantled down, each glyph for 3 Ink', () => {
    const full = hearth();
    full.run!.satchel = Array.from({ length: 11 }, () => g('inflection', 'far'));
    const session = withStage(full, { kind: 'loot', node: '0-0', ink: 8, glyphs: [g('source', 'water'), g('source', 'frost')], then: 'map', bounty: [] });
    expect(takeLoot(session).rejection).toBe('satchel_full');
    expect(takeLoot(session, [0, 0]).rejection).toBe('bad_dismantle');
    const taken = takeLoot(session, [0]);
    expect(taken.rejection).toBeNull();
    expect(taken.session.run!.satchel).toHaveLength(12);
    expect(taken.session.run!.ink).toBe(8 + 3);

    const loose = dismantleGlyph(taken.session, 0);
    expect(loose.session.run!.satchel).toHaveLength(11);
    expect(loose.session.run!.ink).toBe(14);
  });

  it('a Discovery states its effects and applies them, sending glyphs through the loot screen', () => {
    const carrel = DISCOVERIES.find((d) => d.id === 'drowned_carrel')!;
    let session = withStage(hearth(), { kind: 'discovery', node: '2-0', event: carrel.id });
    expect(chooseDiscovery(session, 9).rejection).toBe('no_such_option');
    session = chooseDiscovery(session, 1).session;
    expect(session.run!.hp).toBe(26);
    expect(session.profile.codex.reactions).toContain('lightning:puddle:conduct');
    expect(session.run!.stage).toMatchObject({ kind: 'loot', glyphs: [g('source', 'lightning')], then: 'map' });
  });

  it('a Scriptorium rests you once for 30% and allows a full rewrite from what you own', () => {
    const hurt = hearth();
    hurt.run!.hp = 10;
    let session = withStage(hurt, { kind: 'scriptorium', node: '2-0', rested: false });
    session = restAtScriptorium(session).session;
    expect(session.run!.hp).toBe(19);
    expect(restAtScriptorium(session).rejection).toBe('rested_already');

    const grimoire = structuredClone(session.run!.grimoire);
    grimoire[3] = { name: null, primary: clause('wave', 'water', [], ['far']), links: [] };
    const rewritten = rewriteGrimoire(session, grimoire);
    expect(rewritten.rejection).toBeNull();
    expect(rewritten.session.run!.satchel).toEqual([]);
    grimoire[2] = { name: null, primary: clause('beam', 'lightning'), links: [] };
    expect(rewriteGrimoire(session, grimoire).rejection).toBe('missing_glyphs');
    expect(leaveScriptorium(session).session.run!.stage).toEqual({ kind: 'map' });
  });

  it('plays a whole seeded expedition through the API, from the entry to beating the Warden', () => {
    let session = startExpedition(veteran(), 'hearthwright', 'full-run').session;
    // Sturdy enough that the greedy test player's poor tactics don't decide the outcome; this tests the flow.
    session.run!.hp = session.run!.maxHp = 400;
    const report = playExpedition(session, varied);
    expect(report.outcome).toBe('victory');
    const kinds = new Set(report.path.map((id) => report.session.run!.map.nodes.find((n) => n.id === id)!.kind));
    expect(kinds.has('warden')).toBe(true);
    expect(kinds.size).toBeGreaterThanOrEqual(4);
    expect(report.path).toHaveLength(FOLIO_LAYERS);
    expect(report.session.profile.wardensDefeated).toBe(1);
    expect(report.session.run!.insightEarned).toBeGreaterThanOrEqual(INSIGHT.warden);
  }, 60_000);

  it('a lost fight ends the run with a Post-Mortem', () => {
    let session = enterNode(hearth(), entryNode(hearth().run!.map).id).session;
    session.run!.encounter!.battle.units.find((u) => u.id === session.run!.encounter!.player)!.hp = 1;
    session.run!.encounter!.battle.units.find((u) => u.id === session.run!.encounter!.player)!.alive = true;
    for (let i = 0; i < 12 && session.run!.stage.kind === 'encounter'; i++) session = encounterAction(session, { kind: 'end_turn' }).session;
    expect(session.run!.stage).toEqual({ kind: 'over', outcome: 'defeat' });
    expect(session.run!.postmortem?.cause).toMatch(/you/);
  });
});

describe('saving', () => {
  it('round-trips a run mid-fight and a profile exactly', () => {
    const session = enterNode(hearth(), entryNode(hearth().run!.map).id).session;
    const run = restoreRun(serializeRun(session.run!));
    expect(run).toEqual({ ok: true, value: session.run });
    expect(restoreProfile(serializeProfile(session.profile))).toEqual({ ok: true, value: session.profile });
  });

  it('refuses damaged saves and saves from another schema version, with the reason', () => {
    expect(restoreRun('{not json')).toEqual({ ok: false, error: 'corrupt' });
    expect(restoreRun('[]')).toEqual({ ok: false, error: 'corrupt' });
    expect(restoreRun(JSON.stringify({ ...hearth().run, schemaVersion: 0 }))).toEqual({ ok: false, error: 'outdated' });
    expect(restoreRun(JSON.stringify({ ...hearth().run, map: null }))).toEqual({ ok: false, error: 'corrupt' });
    expect(restoreProfile(JSON.stringify({ schemaVersion: SCHEMA_VERSION }))).toEqual({ ok: false, error: 'corrupt' });
  });
});

// ---------------------------------------------------------------------------
// Apprentice mode (GAME_DESIGN.md §8.4)

/** Win the current fight at once: every hostile falls, then one action lets the loop notice. */
function winFight(session: Session): Session {
  const next = structuredClone(session);
  for (const unit of next.run!.encounter!.battle.units) {
    if (unit.team !== 'hostile') continue;
    unit.hp = 0;
    unit.alive = false;
  }
  const step = encounterAction(next, { kind: 'steady' });
  expect(step.rejection).toBeNull();
  return step.session;
}

/** From the map, walk into the next fight node on the leftmost route that has one. */
function nextFight(session: Session): Session {
  const run = session.run!;
  const fight = choices(run.map, run.position).find((n) => n.kind === 'skirmish' || n.kind === 'elite') ?? choices(run.map, run.position)[0]!;
  const entered = enterNode(session, fight.id).session;
  // Walk straight through a Merchant or a Cache; neither is a fight.
  if (entered.run!.stage.kind === 'merchant') return leaveMerchant(entered).session;
  if (entered.run!.stage.kind === 'cache') return takeLoot(chooseCache(entered, 0).session).session;
  return entered;
}

describe('Apprentice mode', () => {
  it("a profile's first expedition is the tutorial: a small kit, one loose Water glyph, and an opening Margin Note that says why", () => {
    const { session } = startExpedition(newSession(), 'hearthwright', 'apprentice');
    const run = session.run!;
    expect(run.apprentice).toBe(true);
    expect(run.grimoire.filter((sp) => glyphsOf(sp).length > 0).map((sp) => sp.primary)).toEqual(TUTORIAL_KIT.spells.map((sp) => sp.primary));
    expect(run.satchel).toEqual([g('source', 'water')]);
    expect(run.stage).toEqual({ kind: 'margin_note' });
    expect(run.lesson).toBe(OPENING_LESSON);
    expect(session.profile.fullGrammar).toBe(false);
    expect(visibleFeatures(session.profile)).toEqual([]);
  });

  it('the second expedition skips the tutorial and shows the whole grammar, which can be turned back off', () => {
    const second = startExpedition({ ...newSession(), profile: { ...newProfile(), runs: 1 } }, 'hearthwright', 'returning').session;
    expect(second.run!.apprentice).toBe(false);
    expect(second.run!.stage).toEqual({ kind: 'map' });
    expect(visibleFeatures(second.profile)).toEqual(FEATURES);
    const off = setFullGrammar(second, false).session;
    expect(off.profile.fullGrammar).toBe(false);
    expect(visibleFeatures(off.profile)).toEqual(off.profile.revealed);
  });

  it('plays the three scripted fights first, pays their fixed spoils, and reveals the grammar as it goes', () => {
    let session = skipMarginNote(startExpedition(newSession(), 'hearthwright', 'lessons').session).session;
    expect(session.run!.lesson).toBeNull();

    session = nextFight(session);
    expect(session.run!.encounter!.name).toBe(SMOULDERING_CARREL.name);
    expect(session.run!.encounter!.lesson).toBe(SMOULDERING_CARREL.lesson);
    session = winFight(session);
    expect(session.run!.stage).toMatchObject({ kind: 'loot', glyphs: [g('behavior', 'bounce')] });
    const took = takeLoot(session);
    expect(took.revealed).toEqual(['behaviors']);
    session = skipMarginNote(took.session).session;

    for (let i = 0; i < 10 && session.run!.fights < 2; i++) {
      session = nextFight(session);
      if (session.run!.stage.kind === 'scriptorium') {
        expect(session.run!.lesson).toBe(SCRIPTORIUM_LESSON);
        expect(session.profile.revealed).toContain('inflections');
        session = leaveScriptorium(session).session;
      } else if (session.run!.stage.kind === 'discovery') session = takeLoot(chooseDiscovery(session, 0).session).session;
    }
    expect(session.run!.encounter!.name).toBe(BEHIND_THE_STACKS.name);
    session = skipMarginNote(takeLoot(winFight(session)).session).session;

    for (let i = 0; i < 10 && session.run!.fights < 3; i++) {
      session = nextFight(session);
      if (session.run!.stage.kind === 'scriptorium') session = leaveScriptorium(session).session;
      else if (session.run!.stage.kind === 'discovery') {
        const chose = chooseDiscovery(session, 0).session;
        session = chose.run!.stage.kind === 'loot' ? takeLoot(chose).session : chose;
      }
    }
    expect(session.run!.encounter!.name).toBe(OPENING_FIGHTS[2]!.name);
    session = winFight(session);
    expect(session.profile.revealed).toEqual(expect.arrayContaining(['behaviors', 'inflections', 'links', 'arena']));
    expect(session.run!.lesson).toBe(ARENA_LESSON);
    session = takeLoot(session).session;
    expect(session.run!.stage).toEqual({ kind: 'margin_note' });
    expect(session.run!.lesson).toBe(ARENA_LESSON);
    session = skipMarginNote(session).session;
    expect(session.run!.lesson).toBeNull();

    // The fourth fight is an ordinary generated one.
    for (let i = 0; i < 10 && session.run!.fights < 4 && session.run!.stage.kind !== 'over'; i++) {
      session = nextFight(session);
      if (session.run!.stage.kind === 'scriptorium') session = leaveScriptorium(session).session;
      else if (session.run!.stage.kind === 'discovery') {
        const chose = chooseDiscovery(session, 0).session;
        session = chose.run!.stage.kind === 'loot' ? takeLoot(chose).session : chose;
      }
    }
    expect(session.run!.fights).toBe(4);
    expect(OPENING_FIGHTS.map((f) => f.id)).not.toContain(session.run!.encounter?.id);
  });

  it('finding a glyph reveals its family', () => {
    let session = startExpedition(newSession(), 'hearthwright', 'find').session;
    session = withStage(session, { kind: 'loot', node: '0-0', ink: 0, glyphs: [g('trigger', 'on_death'), g('inflection', 'potent')], then: 'map', bounty: [] });
    const step = takeLoot(session);
    expect(step.revealed).toEqual(['links', 'inflections']);
  });

  it('beating the Warden opens conditions', () => {
    let session = hearth();
    session.run!.map.nodes.find((n) => n.layer === 0)!.kind = 'warden';
    session = winFight(enterNode(session, '0-0').session);
    expect(session.run!.stage).toEqual({ kind: 'over', outcome: 'victory' });
    expect(session.profile.revealed).toContain('conditions');
  });
});

describe('the scripted lessons hold under the real rules', () => {
  const setup = { grimoire: [...TUTORIAL_KIT.spells], hp: 30, maxHp: 30 };
  const water = { name: 'Brine Bolt', primary: clause('projectile', 'water'), links: [] };

  function wardFireDamage(firebreak: boolean): number {
    let state: EncounterState = SMOULDERING_CARREL.build({ ...setup, grimoire: [water] });
    const { ctx } = makeCtx(state.battle);
    startEncounter(ctx, state);
    const ward = state.goal.kind === 'protect' ? state.goal.ward : -1;
    if (firebreak) {
      const cast = encounterCast(state, 's0', { x: 3, y: 8 }, { forceParadox: 'none' });
      expect(cast.rejection).toBeNull();
      state = cast.state;
    }
    let burnt = 0;
    for (let round = 0; round < 7 && !state.outcome; round++) {
      const next = encounterEndTurn(state);
      burnt += next.events.filter((e) => e.kind === 'damage' && e.unit === ward && e.source === 'fire').length;
      state = next.state;
    }
    return burnt;
  }

  it('The Smouldering Carrel: left alone the fire reaches the Reliquary; one Water bolt into the slick stops it', () => {
    expect(wardFireDamage(false)).toBeGreaterThan(0);
    expect(wardFireDamage(true)).toBe(0);
  });

  it('Behind the Stacks: no straight throw from the start reaches the Tome, and a Bounce bolt off the wall does', () => {
    const bolt = { name: null, primary: clause('projectile', 'fire'), links: [] };
    const bouncing = { name: null, primary: clause('projectile', 'fire', ['bounce']), links: [] };
    const encounter = BEHIND_THE_STACKS.build({ ...setup, grimoire: [bolt, bouncing] });
    const tome = encounter.battle.units.find((u) => u.name === 'Bound Tome')!;
    const hits = (slot: string) => {
      let n = 0;
      for (let x = 0; x < encounter.battle.board.width; x++) {
        for (let y = 0; y < encounter.battle.board.height; y++) {
          const p = previewCast(encounter.battle, encounter.player, slot, { x, y });
          if (p.ok && p.units.some((u) => u.unit === tome.id && u.damage > 0)) n += 1;
        }
      }
      return n;
    };
    expect(hits('s0')).toBe(0);
    expect(hits('s1')).toBeGreaterThan(0);
  });

  it('every scripted room passes the chamber validator', () => {
    for (const fight of OPENING_FIGHTS) expect(validateEncounter(fight.build(setup)), fight.id).toEqual([]);
  });
});
