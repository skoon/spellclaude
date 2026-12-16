import type { Glyph } from '../api/editor';
import { blankIncantation } from '../api/editor';
import { encounterAct, type EncounterAction, type EncounterRejection } from '../api/encounter';
import { Rng } from '../core/rng';
import { startEncounter } from '../encounter/loop';
import type { Incantation } from '../grammar/types';
import { makeCtx } from '../tactics/context';
import type { TacticsEvent } from '../tactics/events';
import { ARENA_LESSON, OPENING_LESSON, SCRIPTORIUM_LESSON, TUTORIAL_KIT, reveal, revealForGlyphs, type Feature } from './apprentice';
import { emptyRecord, knowGlyphs, newProfile, record, recordEvents, recordGlyphs, recordWarden } from './codex';
import { CACHE_CHOICES, DISCIPLINES, DISCOVERIES, GRIMOIRE_SLOTS, MERCHANT, SCRIPTORIUM_REST, STARTING_HP, STYLE, type DiscoveryEvent } from './content';
import { buildEncounter } from './encounters';
import { DISMANTLE_INK, SATCHEL_LIMIT, checkMarginNote, checkRewrite, glyphKey, glyphsOf, type RewriteRejection } from './inventory';
import { choices, generateMap, nodeById } from './map';
import { postMortem } from './postmortem';
import { drawGlyph, rollLoot } from './rewards';
import { OPENING_FIGHTS } from './scripted';
import type { EncounterState } from '../encounter/types';
import { SCHEMA_VERSION, type Bounty, type DisciplineId, type ExpeditionState, type MapNode, type Session, type Stage, type StyleTally, type Ware } from './types';

/**
 * The expedition (GAME_DESIGN.md §4.1): a pure state machine over `Session`.
 * Every action takes a session and returns a new one with the events it
 * produced, or the unchanged session and the reason it was refused. The
 * client never edits a run directly.
 */

export type RunRejection =
  | 'no_run'
  | 'run_in_progress'
  | 'wrong_stage'
  | 'not_reachable'
  | 'locked'
  | 'unlocked_already'
  | 'not_enough_insight'
  | 'rested_already'
  | 'no_such_option'
  | 'satchel_full'
  | 'bad_dismantle'
  | 'not_enough_ink'
  | 'sold_out'
  | RewriteRejection
  | EncounterRejection;

export interface RunStep {
  readonly session: Session;
  readonly events: readonly TacticsEvent[];
  readonly rejection: RunRejection | null;
  /** Editor features this step revealed for the first time (Apprentice mode). */
  readonly revealed: readonly Feature[];
}

export const newSession = (): Session => ({ profile: newProfile(), run: null });

const refuse = (session: Session, rejection: RunRejection): RunStep => ({ session, events: [], rejection, revealed: [] });

const done = (before: Session, after: Session, events: readonly TacticsEvent[] = []): RunStep => ({
  session: after,
  events,
  rejection: null,
  revealed: after.profile.revealed.filter((f) => !before.profile.revealed.includes(f)),
});

/** Stages that carry no lesson of their own; arriving at one ends the previous lesson. */
const QUIET: readonly Stage['kind'][] = ['map', 'encounter', 'discovery', 'over'];

type Mutation = (next: Session & { run: ExpeditionState }, events: TacticsEvent[]) => RunRejection | null;

/** Clone, mutate, and hand back — or refuse and hand back the original untouched. */
function withRun(session: Session, stages: readonly Stage['kind'][] | 'any', mutate: Mutation): RunStep {
  if (!session.run) return refuse(session, 'no_run');
  if (stages !== 'any' && !stages.includes(session.run.stage.kind)) return refuse(session, 'wrong_stage');
  const next = structuredClone(session) as Session & { run: ExpeditionState };
  const events: TacticsEvent[] = [];
  const rejection = mutate(next, events);
  if (rejection) return refuse(session, rejection);
  if (QUIET.includes(next.run.stage.kind)) next.run.lesson = null;
  return done(session, next, events);
}

// ------------------------------------------------------------ starting out

export function unlockDiscipline(session: Session, id: DisciplineId): RunStep {
  const discipline = DISCIPLINES[id];
  if (session.profile.disciplines.includes(id)) return refuse(session, 'unlocked_already');
  if (session.profile.insight < discipline.cost) return refuse(session, 'not_enough_insight');
  const next = structuredClone(session);
  next.profile.insight -= discipline.cost;
  next.profile.disciplines.push(id);
  return done(session, next);
}

export function startExpedition(session: Session, discipline: DisciplineId, seed: string): RunStep {
  if (session.run && session.run.stage.kind !== 'over') return refuse(session, 'run_in_progress');
  if (!session.profile.disciplines.includes(discipline)) return refuse(session, 'locked');
  // A profile's first expedition is the tutorial (GAME_DESIGN.md §8.4).
  const apprentice = session.profile.runs === 0;
  const kit = apprentice ? TUTORIAL_KIT : DISCIPLINES[discipline];
  const next = structuredClone(session);
  const grimoire = [...kit.spells.map((s) => structuredClone(s) as Incantation)];
  while (grimoire.length < GRIMOIRE_SLOTS) grimoire.push(blankIncantation());
  const run: ExpeditionState = {
    schemaVersion: SCHEMA_VERSION,
    seed,
    folio: 'drowned_archive',
    discipline,
    map: generateMap(seed),
    position: null,
    visited: [],
    hp: STARTING_HP,
    maxHp: STARTING_HP,
    grimoire,
    satchel: kit.loose.map((g) => ({ ...g })),
    ink: 0,
    stage: apprentice ? { kind: 'margin_note' } : { kind: 'map' },
    encounter: null,
    recorded: emptyRecord(),
    insightEarned: 0,
    postmortem: null,
    apprentice,
    fights: 0,
    lesson: apprentice ? OPENING_LESSON : null,
    style: null,
  };
  // Returning players see the whole grammar by default; they can turn it back off.
  if (session.profile.runs === 1) next.profile.fullGrammar = true;
  next.profile.runs += 1;
  const owned = [...run.satchel, ...kit.spells.flatMap(glyphsOf)];
  knowGlyphs(next.profile, owned);
  revealForGlyphs(next.profile, owned);
  next.run = run;
  return done(session, next);
}

export function abandonExpedition(session: Session): RunStep {
  if (!session.run) return refuse(session, 'no_run');
  return done(session, { ...structuredClone(session), run: null });
}

// ----------------------------------------------------------------- the map

export function enterNode(session: Session, nodeId: string): RunStep {
  return withRun(session, ['map'], (next, events) => {
    const run = next.run;
    if (!choices(run.map, run.position).some((n) => n.id === nodeId)) return 'not_reachable';
    const node = nodeById(run.map, nodeId);
    run.position = node.id;
    run.visited.push(node.id);

    switch (node.kind) {
      case 'skirmish':
      case 'elite':
      case 'warden': {
        const encounter = encounterFor(run, node);
        run.fights += 1;
        run.style = { startHp: run.hp, extraKills: 0, reactions: 0 };
        const { ctx, events: started } = makeCtx(encounter.battle, events);
        startEncounter(ctx, encounter);
        for (const unit of encounter.battle.units) if (unit.team === 'hostile') record(next.profile, run, 'enemies', unit.name);
        recordEvents(next.profile, run, started);
        run.encounter = encounter;
        run.stage = { kind: 'encounter', node: node.id };
        return null;
      }
      case 'discovery': {
        const event = new Rng(`${run.seed}::discovery:${node.id}`).pick(DISCOVERIES);
        run.stage = { kind: 'discovery', node: node.id, event: event.id };
        return null;
      }
      case 'scriptorium':
        run.stage = { kind: 'scriptorium', node: node.id, rested: false };
        // The first Scriptorium opens Inflections, the full cost rows and the lint.
        if (!next.profile.revealed.includes('inflections')) {
          reveal(next.profile, ['inflections']);
          run.lesson = SCRIPTORIUM_LESSON;
        }
        return null;
      case 'merchant':
        run.stage = { kind: 'merchant', node: node.id, wares: merchantWares(run.seed, node) };
        return null;
      case 'cache':
        run.stage = { kind: 'cache', node: node.id, glyphs: cacheGlyphs(run.seed, node) };
        return null;
    }
  });
}

/** The fight waiting at a node: scripted for an Apprentice's opening, otherwise built from the node's seed. */
function encounterFor(run: ExpeditionState, node: MapNode): EncounterState {
  const scripted = openingFight(run, node);
  const setup = { node, seed: run.seed, grimoire: run.grimoire, hp: run.hp, maxHp: run.maxHp };
  return scripted ? scripted.build(setup) : buildEncounter(setup);
}

const FIGHTS: readonly MapNode['kind'][] = ['skirmish', 'elite', 'warden'];

/**
 * Scouting: who waits at a node you could walk to next, as unit names. The
 * fight is built exactly as entering would build it, so the list is the truth.
 * Empty for anything that is not a fight.
 */
export function scoutNode(run: ExpeditionState, nodeId: string): string[] {
  const node = nodeById(run.map, nodeId);
  if (!FIGHTS.includes(node.kind)) return [];
  return encounterFor(run, node).battle.units.filter((u) => u.team === 'hostile').map((u) => u.name);
}

/** Distinct glyphs from one seed stream, the first `rare` of them from the rare pool. */
function distinctGlyphs(rng: Rng, count: number, rare: number): Glyph[] {
  const out: Glyph[] = [];
  for (let tries = 0; out.length < count; tries++) {
    if (tries > 100) throw new Error(`Could not draw ${count} distinct glyphs`);
    const glyph = drawGlyph(rng, out.length < rare);
    if (!out.some((g) => glyphKey(g) === glyphKey(glyph))) out.push(glyph);
  }
  return out;
}

function merchantWares(seed: string, node: MapNode): Ware[] {
  const [rare, ...commons] = distinctGlyphs(new Rng(`${seed}::merchant:${node.id}`), 3, 1);
  return [
    ...commons.map((glyph): Ware => ({ kind: 'glyph', glyph, price: MERCHANT.common, sold: false })),
    { kind: 'glyph', glyph: rare!, price: MERCHANT.rare, sold: false },
    { kind: 'draught', heal: MERCHANT.draught.heal, price: MERCHANT.draught.price, sold: false },
  ];
}

const cacheGlyphs = (seed: string, node: MapNode): Glyph[] => distinctGlyphs(new Rng(`${seed}::cache:${node.id}`), CACHE_CHOICES, 1);

/** An Apprentice run's first three fights are the scripted lessons, whatever the map says. The Warden never is. */
function openingFight(run: ExpeditionState, node: MapNode) {
  return run.apprentice && node.kind !== 'warden' ? (OPENING_FIGHTS[run.fights] ?? null) : null;
}

// ------------------------------------------------------------------ fights

/** Play one action in the current fight. When it ends, the run moves on to loot, or to the Post-Mortem. */
export function encounterAction(session: Session, action: EncounterAction): RunStep {
  return withRun(session, ['encounter'], (next, events) => {
    const run = next.run;
    const before = run.encounter!;
    const step = encounterAct(before, action);
    if (step.rejection) return step.rejection;
    if (run.style) tally(run.style, before, action, step.events);
    events.push(...step.events);
    run.encounter = step.state;
    recordEvents(next.profile, run, step.events);
    const player = step.state.battle.units.find((u) => u.id === step.state.player)!;
    run.hp = Math.max(0, player.hp);

    const style = run.style;
    if (step.state.outcome !== null) run.style = null;
    if (step.state.outcome === 'defeat') {
      run.postmortem = postMortem(step.state, step.events);
      run.stage = { kind: 'over', outcome: 'defeat' };
    } else if (step.state.outcome === 'victory') {
      const node = nodeById(run.map, (run.stage as Extract<Stage, { kind: 'encounter' }>).node);
      if (node.kind === 'warden') {
        recordWarden(next.profile, run);
        reveal(next.profile, ['conditions']);
        run.stage = { kind: 'over', outcome: 'victory' };
      } else {
        // `fights` has already counted this one.
        const scripted = run.apprentice ? OPENING_FIGHTS[run.fights - 1] : undefined;
        const loot = scripted ? scripted.loot : rollLoot(run.seed, node);
        if (!style) throw new Error('A fight was won without a style tally');
        const bounty = styleBounty(style, run.hp);
        run.stage = { kind: 'loot', node: node.id, ink: loot.ink, glyphs: [...loot.glyphs], then: 'margin_note', bounty };
        if (scripted && run.fights === OPENING_FIGHTS.length) {
          reveal(next.profile, ['links', 'arena']);
          run.lesson = ARENA_LESSON;
        }
      }
    }
    return null;
  });
}

/** Count what this action showed: kills past the first in one cast, and terrain reactions during your own turn. */
function tally(style: StyleTally, before: EncounterState, action: EncounterAction, events: readonly TacticsEvent[]): void {
  if (action.kind === 'end_turn') return;
  const hostile = new Set(before.battle.units.filter((u) => u.team === 'hostile').map((u) => u.id));
  if (action.kind === 'cast') {
    const kills = events.filter((e) => e.kind === 'died' && hostile.has(e.unit)).length;
    style.extraKills += Math.max(0, kills - 1);
  }
  style.reactions += events.filter((e) => e.kind === 'terrain.reacted').length;
}

/** The style bounty for a won fight, one line per thing done well. */
export function styleBounty(style: StyleTally, endHp: number): Bounty[] {
  const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
  const out: Bounty[] = [];
  if (style.extraKills > 0) out.push({ reason: `${plural(style.extraKills, 'extra kill')} in a single cast`, ink: style.extraKills * STYLE.extraKill });
  if (style.reactions > 0) out.push({ reason: `${plural(style.reactions, 'terrain reaction')} set off`, ink: Math.min(STYLE.reactionCap, style.reactions * STYLE.reaction) });
  if (endHp >= style.startHp) out.push({ reason: 'Won without losing HP', ink: STYLE.untouched });
  return out;
}

// ---------------------------------------------------------- between fights

/**
 * Take what a fight or a Discovery paid. If the Satchel would hold more than
 * twelve, `dismantle` names which glyphs to break down for Ink — indices into
 * the Satchel as it would be with the new glyphs appended.
 */
export function takeLoot(session: Session, dismantle: readonly number[] = []): RunStep {
  return withRun(session, ['loot'], (next) => {
    const run = next.run;
    const loot = run.stage as Extract<Stage, { kind: 'loot' }>;
    const combined = [...run.satchel, ...loot.glyphs];
    const unique = new Set(dismantle);
    if (unique.size !== dismantle.length || dismantle.some((i) => !Number.isInteger(i) || i < 0 || i >= combined.length)) return 'bad_dismantle';
    const kept = combined.filter((_, i) => !unique.has(i));
    if (kept.length > SATCHEL_LIMIT) return 'satchel_full';
    recordGlyphs(next.profile, run, loot.glyphs);
    revealForGlyphs(next.profile, loot.glyphs);
    run.satchel = kept;
    run.ink += loot.ink + loot.bounty.reduce((sum, b) => sum + b.ink, 0) + unique.size * DISMANTLE_INK;
    run.encounter = null;
    run.stage = loot.then === 'margin_note' ? { kind: 'margin_note' } : { kind: 'map' };
    return null;
  });
}

/** The Margin Note: one glyph added, removed or swapped in one spell, for free, after a fight. */
export function reviseSpell(session: Session, grimoire: readonly Incantation[]): RunStep {
  return withRun(session, ['margin_note'], (next) => {
    const run = next.run;
    const checked = checkMarginNote(run.satchel, run.grimoire, grimoire);
    if (!checked.ok) return checked.error;
    run.grimoire = structuredClone([...grimoire]);
    run.satchel = checked.value.satchel;
    run.stage = { kind: 'map' };
    return null;
  });
}

export const skipMarginNote = (session: Session): RunStep =>
  withRun(session, ['margin_note'], (next) => {
    next.run.stage = { kind: 'map' };
    return null;
  });

/** Break a loose glyph down into Ink. Whenever the run is at rest between fights. */
export const dismantleGlyph = (session: Session, index: number): RunStep =>
  withRun(session, ['map', 'margin_note', 'scriptorium', 'merchant'], (next) => {
    const run = next.run;
    if (!Number.isInteger(index) || index < 0 || index >= run.satchel.length) return 'bad_dismantle';
    run.satchel.splice(index, 1);
    run.ink += DISMANTLE_INK;
    return null;
  });

export const discoveryEvent = (id: string): DiscoveryEvent => {
  const event = DISCOVERIES.find((d) => d.id === id);
  if (!event) throw new Error(`No Discovery '${id}'`);
  return event;
};

export function chooseDiscovery(session: Session, option: number): RunStep {
  return withRun(session, ['discovery'], (next) => {
    const run = next.run;
    const stage = run.stage as Extract<Stage, { kind: 'discovery' }>;
    const chosen = discoveryEvent(stage.event).options[option];
    if (!chosen) return 'no_such_option';
    const rng = new Rng(`${run.seed}::discovery-reward:${stage.node}:${option}`);
    const glyphs: Glyph[] = [];
    let ink = 0;
    for (const effect of chosen.effects) {
      switch (effect.kind) {
        case 'glyph':
          glyphs.push({ ...effect.glyph });
          break;
        case 'rare_glyph':
          glyphs.push(drawGlyph(rng, true));
          break;
        case 'ink':
          ink += effect.amount;
          break;
        case 'hp':
          // A Discovery can hurt, but never kill: it leaves you at 1.
          run.hp = Math.max(1, Math.min(run.maxHp, run.hp + effect.amount));
          break;
        case 'heal':
          run.hp = Math.min(run.maxHp, run.hp + Math.round(run.maxHp * effect.fraction));
          break;
        case 'record_reaction':
          record(next.profile, run, 'reactions', effect.key);
          break;
      }
    }
    run.stage = glyphs.length > 0 || ink > 0 ? { kind: 'loot', node: stage.node, ink, glyphs, then: 'map', bounty: [] } : { kind: 'map' };
    return null;
  });
}

/** Show every slot, or only what Apprentice mode has revealed. A profile setting; works with or without a run. */
export function setFullGrammar(session: Session, on: boolean): RunStep {
  const next = structuredClone(session);
  next.profile.fullGrammar = on;
  return done(session, next);
}

// ------------------------------------------------------------- Scriptorium

export const restAtScriptorium = (session: Session): RunStep =>
  withRun(session, ['scriptorium'], (next) => {
    const run = next.run;
    const stage = run.stage as Extract<Stage, { kind: 'scriptorium' }>;
    if (stage.rested) return 'rested_already';
    run.hp = Math.min(run.maxHp, run.hp + Math.round(run.maxHp * SCRIPTORIUM_REST));
    stage.rested = true;
    return null;
  });

/** A full rewrite: any grimoire you can write from the glyphs you own. */
export const rewriteGrimoire = (session: Session, grimoire: readonly Incantation[]): RunStep =>
  withRun(session, ['scriptorium'], (next) => {
    const run = next.run;
    const checked = checkRewrite(run.satchel, run.grimoire, grimoire);
    if (!checked.ok) return checked.error;
    run.grimoire = structuredClone([...grimoire]);
    run.satchel = checked.value.satchel;
    return null;
  });

export const leaveScriptorium = (session: Session): RunStep =>
  withRun(session, ['scriptorium'], (next) => {
    next.run.stage = { kind: 'map' };
    return null;
  });

// ------------------------------------------------------ Merchant and Cache

/** Buy one ware: a glyph goes to the Satchel, a draught heals at once. */
export const buyWare = (session: Session, index: number): RunStep =>
  withRun(session, ['merchant'], (next) => {
    const run = next.run;
    const ware = (run.stage as Extract<Stage, { kind: 'merchant' }>).wares[index];
    if (!ware) return 'no_such_option';
    if (ware.sold) return 'sold_out';
    if (run.ink < ware.price) return 'not_enough_ink';
    if (ware.kind === 'glyph') {
      if (run.satchel.length >= SATCHEL_LIMIT) return 'satchel_full';
      run.satchel.push({ ...ware.glyph });
      recordGlyphs(next.profile, run, [ware.glyph]);
      revealForGlyphs(next.profile, [ware.glyph]);
    } else {
      run.hp = Math.min(run.maxHp, run.hp + ware.heal);
    }
    run.ink -= ware.price;
    ware.sold = true;
    return null;
  });

export const leaveMerchant = (session: Session): RunStep =>
  withRun(session, ['merchant'], (next) => {
    next.run.stage = { kind: 'map' };
    return null;
  });

/** Keep one glyph from a Sealed Cache. It arrives through the loot screen, which handles a full Satchel. */
export const chooseCache = (session: Session, index: number): RunStep =>
  withRun(session, ['cache'], (next) => {
    const run = next.run;
    const stage = run.stage as Extract<Stage, { kind: 'cache' }>;
    const glyph = stage.glyphs[index];
    if (!glyph) return 'no_such_option';
    run.stage = { kind: 'loot', node: stage.node, ink: 0, glyphs: [glyph], then: 'map', bounty: [] };
    return null;
  });
