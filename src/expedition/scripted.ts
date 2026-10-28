import type { Glyph } from '../api/editor';
import { addBoundTome, addInkling, addTideAcolyte } from '../encounter/content';
import type { EncounterState, Fixture, Goal } from '../encounter/types';
import { CONDUCTIVE_STACKS } from '../grammar/law';
import type { Incantation } from '../grammar/types';
import { addUnit, createBattle } from '../tactics/battle';
import { makeCtx } from '../tactics/context';
import type { Coord } from '../tactics/events';
import { setGround } from '../tactics/terrain';
import type { BattleState, Unit } from '../tactics/types';
import { CHAMBERS, fillChamber } from './chambers';
import { glyphsOf } from './inventory';
import type { Loot } from './rewards';

/**
 * The first run's opening fights (GAME_DESIGN.md §8.4): hand-built rooms, each
 * with one lesson and fixed spoils that set up the next one. They replace the
 * first three generated fights of an Apprentice run, whatever the map says.
 */

export interface ScriptedFight {
  readonly id: string;
  readonly name: string;
  readonly lesson: string;
  readonly loot: Loot;
  readonly build: (player: PlayerSetup) => EncounterState;
}

export interface PlayerSetup {
  readonly grimoire: readonly Incantation[];
  readonly hp: number;
  readonly maxHp: number;
}

const g = (family: Glyph['family'], id: string): Glyph => ({ family, id }) as Glyph;

function room(
  id: string,
  name: string,
  lesson: string,
  rows: readonly string[],
  spawn: Coord,
  setup: PlayerSetup,
  populate: (battle: BattleState, player: Unit) => Goal,
  fixtures: Fixture[] = [],
  elevation?: readonly string[],
): EncounterState {
  const battle = createBattle(rows, `scripted:${id}`, elevation);
  battle.law = CONDUCTIVE_STACKS;
  const player = addUnit(battle, { name: 'Apostate', glyph: '@', team: 'player', ...spawn, maxHp: setup.maxHp, spells: setup.grimoire.filter((s) => glyphsOf(s).length > 0) });
  player.hp = setup.hp;
  const goal = populate(battle, player);
  const objective =
    goal.kind === 'protect' ? 'Protect: keep the Reliquary out of the fire, and defeat every enemy.' : goal.kind === 'survive' ? `Survive until round ${goal.rounds} ends.` : 'Rout: defeat every enemy.';
  return { id, name, objective, goal, tide: null, lesson, battle, player: player.id, intents: [], fixtures, phase: 'player', outcome: null };
}

/**
 * 1 · Fire you must put out. The ink by the Reliquary is already burning and
 * spreads a tile a round. Water washes ink away, so one Water bolt into the
 * slick ahead of the flames is a firebreak.
 */
export const SMOULDERING_CARREL: ScriptedFight = {
  id: 'smouldering_carrel',
  name: 'The Smouldering Carrel',
  lesson: 'The ink is burning toward the Reliquary, a tile every round. Water washes ink away: one Water bolt into the slick ahead of the flames makes a firebreak.',
  loot: { ink: 8, glyphs: [g('behavior', 'bounce')] },
  build: (setup) =>
    room(
      'smouldering_carrel',
      'The Smouldering Carrel',
      SMOULDERING_CARREL.lesson,
      [
        '############',
        '#..........#',
        '#..........#',
        '#..........#',
        '#.....x.~~x#',
        '#..........#',
        '#..........#',
        '#..........#',
        '#.&&&&&....#',
        '############',
      ],
      { x: 2, y: 2 },
      setup,
      (battle) => {
        const { ctx } = makeCtx(battle);
        setGround(ctx, { x: 1, y: 8 }, 'ink', null);
        setGround(ctx, { x: 6, y: 8 }, 'flames', 3);
        addInkling(battle, { x: 9, y: 2 });
        addInkling(battle, { x: 7, y: 6 });
        const ward = addUnit(battle, { name: 'Reliquary', glyph: 'R', team: 'player', kind: 'construct', x: 1, y: 8, maxHp: 12, apMax: 0, manaMax: 0 });
        return { kind: 'protect', ward: ward.id };
      },
    ),
};

/**
 * 2 · The enemy behind cover. From the spawn, no straight throw reaches the
 * Bound Tome behind the shelves; a bolt with Bounce does, off the north wall.
 * Walking out or breaking the shelves also work — they just cost more.
 */
export const BEHIND_THE_STACKS: ScriptedFight = {
  id: 'behind_the_stacks',
  name: 'Behind the Stacks',
  lesson: 'A Bound Tome hides behind the stacks: nothing thrown straight from where you stand can reach it. Give your bolt Bounce and skim it off the wall — or walk into the open, or break the shelves.',
  loot: { ink: 10, glyphs: [g('inflection', 'far'), g('inflection', 'selective')] },
  build: (setup) =>
    room(
      'behind_the_stacks',
      'Behind the Stacks',
      BEHIND_THE_STACKS.lesson,
      [
        '############',
        '#..........#',
        '#..........#',
        '#.....=....#',
        '#.....=....#',
        '#.x...=....#',
        '#..~~......#',
        '#..~~....&&#',
        '#..........#',
        '############',
      ],
      { x: 2, y: 3 },
      setup,
      (battle) => {
        addBoundTome(battle, { x: 7, y: 3 });
        addInkling(battle, { x: 9, y: 6 });
        addInkling(battle, { x: 10, y: 8 });
        return { kind: 'rout' };
      },
    ),
};

/**
 * 3 · The Acolytes' water. A Tide Acolyte floods you and then Arcs you; the
 * sluice lever takes its water away. The spoils open linked clauses.
 */
export const THE_SLUICE: ScriptedFight = {
  id: 'the_sluice',
  name: 'The Sluice Gallery',
  lesson: 'Tide Acolytes flood you first and Arc you second. Stay dry — or pull the sluice lever and take their water away.',
  loot: { ink: 10, glyphs: [g('trigger', 'on_impact'), g('form', 'zone')] },
  build: (setup) => {
    const template = CHAMBERS.find((c) => c.id === 'sluice_gallery')!;
    const chamber = fillChamber({ ...template, fixedPatches: { '1': '~' }, rows: template.rows.map((r) => r.replace(/c/g, '=')) }, 'scripted:the_sluice');
    return room(
      'the_sluice',
      THE_SLUICE.name,
      THE_SLUICE.lesson,
      chamber.rows,
      chamber.spawn,
      setup,
      (battle) => {
        addTideAcolyte(battle, chamber.enemySpawns[1]!);
        addInkling(battle, chamber.enemySpawns[4]!);
        addInkling(battle, chamber.enemySpawns[6]!);
        return { kind: 'rout' };
      },
      chamber.fixtures,
    );
  },
};

export const OPENING_FIGHTS: readonly ScriptedFight[] = [SMOULDERING_CARREL, BEHIND_THE_STACKS, THE_SLUICE];
