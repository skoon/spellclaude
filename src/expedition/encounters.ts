import { directionTowards } from '../grid/coords';
import { Rng } from '../core/rng';
import { addArchivistSentinel, addBoundTome, addDrownedLexicon, addInkling, addTideAcolyte } from '../encounter/content';
import type { EncounterState, Goal, Tide } from '../encounter/types';
import { CONDUCTIVE_STACKS } from '../grammar/law';
import type { Incantation } from '../grammar/types';
import { addUnit, createBattle } from '../tactics/battle';
import type { Coord } from '../tactics/events';
import type { BattleState, Unit } from '../tactics/types';
import { CHAMBERS, DROWNED_NAVE, fillChamber, validateEncounter, type Chamber } from './chambers';
import { glyphsOf } from './inventory';
import type { MapNode } from './types';

/**
 * Turning a map node into a fight (GAME_DESIGN.md §4.4):
 *   chamber template + socket fills + squad to a threat budget + objective + seed.
 * Assembly retries with a new variant until the result passes the chamber
 * validator, so a bad roll never reaches the player.
 */

export type RosterId = 'inkling' | 'acolyte' | 'tome' | 'sentinel';

interface RosterEntry {
  readonly cost: number;
  readonly weight: number;
  readonly cap: number;
  readonly add: (state: BattleState, at: Coord) => Unit;
}

export const ROSTER: Readonly<Record<RosterId, RosterEntry>> = {
  inkling: { cost: 2, weight: 3, cap: 6, add: addInkling },
  acolyte: { cost: 5, weight: 2, cap: 3, add: addTideAcolyte },
  tome: { cost: 6, weight: 1, cap: 1, add: addBoundTome },
  sentinel: { cost: 7, weight: 1.5, cap: 2, add: addArchivistSentinel },
};

export const MAX_SQUAD = 7;
const MAX_ASSEMBLY_ATTEMPTS = 50;
export const SURVIVE_ROUNDS = 4;
const SURVIVE_BONUS = 4;
const ELITE_BONUS = 8;

/**
 * A squad is bought with `6 + 2 × layer` threat, `+8` for an Elite. §4.4 says
 * `3 × layer` over seven layers; the eleven-layer Folio climbs more gently, so
 * its last choice layer (9) buys 24 where the old layer 5 bought 21.
 */
export const threatBudget = (layer: number, elite: boolean): number => 6 + 2 * layer + (elite ? ELITE_BONUS : 0);

/** Spend a budget on the roster. An Elite always brings a Sentinel or a Tome to lead it. */
export function drawSquad(rng: Rng, budget: number, elite: boolean, room: number): RosterId[] {
  const squad: RosterId[] = [];
  let left = budget;
  const count = (id: RosterId): number => squad.filter((s) => s === id).length;
  const cap = (id: RosterId): number => (id === 'tome' && elite ? 2 : ROSTER[id].cap);

  if (elite) {
    const leader = rng.pick(['sentinel', 'tome'] as const);
    squad.push(leader);
    left -= ROSTER[leader].cost;
  }
  while (squad.length < Math.min(room, MAX_SQUAD)) {
    const affordable = (Object.keys(ROSTER) as RosterId[]).filter((id) => ROSTER[id].cost <= left && count(id) < cap(id));
    if (affordable.length === 0) break;
    const id = rng.weighted(affordable.map((item) => ({ item, weight: ROSTER[item].weight })));
    squad.push(id);
    left -= ROSTER[id].cost;
  }
  return squad;
}

export interface EncounterSetup {
  readonly node: MapNode;
  readonly seed: string;
  readonly grimoire: readonly Incantation[];
  readonly hp: number;
  readonly maxHp: number;
}

/** The fight behind a Skirmish, Elite or Warden node. */
export function buildEncounter(setup: EncounterSetup): EncounterState {
  if (setup.node.kind === 'warden') return buildWardenEncounter(setup);
  if (setup.node.kind !== 'skirmish' && setup.node.kind !== 'elite') throw new Error(`A ${setup.node.kind} node has no fight`);

  for (let attempt = 0; attempt < MAX_ASSEMBLY_ATTEMPTS; attempt++) {
    const rng = new Rng(`${setup.seed}::encounter:${setup.node.id}:${attempt}`);
    const template = rng.pick(CHAMBERS);
    const chamber = fillChamber(template, `${setup.seed}:${setup.node.id}:${attempt}`);
    const goalKind = setup.node.kind === 'elite' ? 'rout' : pickGoal(rng, chamber);
    const budget = threatBudget(setup.node.layer, setup.node.kind === 'elite') + (goalKind === 'survive' ? SURVIVE_BONUS : 0);
    const squad = drawSquad(rng, budget, setup.node.kind === 'elite', chamber.enemySpawns.length);
    const encounter = stage(setup, chamber, `${setup.seed}:${setup.node.id}:${attempt}`, (battle, player) => {
      const spots = rng.shuffled(chamber.enemySpawns);
      squad.forEach((id, i) => face(ROSTER[id].add(battle, spots[i]!), player));
      return goalFor(goalKind, battle, chamber);
    });
    if (validateEncounter(encounter).length === 0) return encounter;
  }
  throw new Error(`No valid chamber for node ${setup.node.id} in ${MAX_ASSEMBLY_ATTEMPTS} attempts`);
}

type GoalKind = Goal['kind'];

function pickGoal(rng: Rng, chamber: Chamber): GoalKind {
  const options: { item: GoalKind; weight: number }[] = [
    { item: 'rout', weight: 6 },
    { item: 'survive', weight: 2 },
  ];
  if (chamber.ward) options.push({ item: 'protect', weight: 2 });
  return rng.weighted(options);
}

function goalFor(kind: GoalKind, battle: BattleState, chamber: Chamber): Goal {
  switch (kind) {
    case 'rout':
      return { kind: 'rout' };
    case 'survive':
      return { kind: 'survive', rounds: SURVIVE_ROUNDS };
    case 'protect': {
      const ward = addUnit(battle, { name: 'Reliquary', glyph: 'R', team: 'player', kind: 'construct', ...chamber.ward!, maxHp: 12, apMax: 0, manaMax: 0 });
      return { kind: 'protect', ward: ward.id };
    }
  }
}

export function objectiveText(goal: Goal): string {
  switch (goal.kind) {
    case 'rout':
      return 'Rout: defeat every enemy.';
    case 'survive':
      return `Survive: still be standing when round ${goal.rounds} ends.`;
    case 'protect':
      return 'Protect: keep the Reliquary standing and defeat every enemy.';
  }
}

/** A warded front faces whoever it came for. */
function face(unit: Unit, toward: Coord): void {
  if (unit.facing) unit.facing = directionTowards(unit, toward);
}

/** Only spells with something written in them are carried into a fight. */
const writtenSpells = (grimoire: readonly Incantation[]): Incantation[] => grimoire.filter((spell) => glyphsOf(spell).length > 0);

function stage(setup: EncounterSetup, chamber: Chamber, seed: string, populate: (battle: BattleState, player: Unit) => Goal, tide: Tide | null = null): EncounterState {
  const battle = createBattle(chamber.rows, seed, chamber.template.elevation);
  battle.law = CONDUCTIVE_STACKS;
  const player = addUnit(battle, { name: 'Apostate', glyph: '@', team: 'player', ...chamber.spawn, maxHp: setup.maxHp, spells: writtenSpells(setup.grimoire) });
  player.hp = setup.hp;
  const goal = populate(battle, player);
  return {
    id: `${setup.node.id}:${chamber.template.id}`,
    name: chamber.template.name,
    objective: objectiveText(goal),
    goal,
    tide,
    battle,
    player: player.id,
    intents: [],
    fixtures: chamber.fixtures,
    phase: 'player',
    outcome: null,
  };
}

// ------------------------------------------------------------------ warden

export const TIDE_ROWS = [8, 7, 6, 5, 4];
export const TIDE_EVERY = 2;

/** The Drowned Lexicon in its flooding nave, with a fixed escort. The lever lowers the water. */
function buildWardenEncounter(setup: EncounterSetup): EncounterState {
  const width = DROWNED_NAVE.rows[0]!.length;
  const tideTiles = TIDE_ROWS.flatMap((y) => Array.from({ length: width }, (_, x) => ({ x, y })));
  const chamber = fillChamber(DROWNED_NAVE, `${setup.seed}:${setup.node.id}`, tideTiles);
  const encounter = stage(
    setup,
    chamber,
    `${setup.seed}:${setup.node.id}`,
    (battle, player) => {
      addDrownedLexicon(battle, chamber.warden!);
      const [a, b, c] = chamber.enemySpawns;
      addInkling(battle, a!);
      addInkling(battle, b!);
      face(addTideAcolyte(battle, c!), player);
      return { kind: 'rout' };
    },
    { every: TIDE_EVERY, nextRound: TIDE_EVERY, rows: [...TIDE_ROWS] },
  );
  const problems = validateEncounter(encounter);
  if (problems.length > 0) throw new Error(`The Warden's chamber is invalid: ${problems.join('; ')}`);
  return { ...encounter, objective: 'Defeat the Drowned Lexicon and its escort. The tide rises every other round.' };
}
