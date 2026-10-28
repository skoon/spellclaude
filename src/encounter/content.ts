import { CONDUCTIVE_STACKS } from '../grammar/law';
import { clause } from '../grammar/spells';
import type { Incantation } from '../grammar/types';
import { addUnit, createBattle } from '../tactics/battle';
import type { BattleState, Unit } from '../tactics/types';
import type { EncounterState, Fixture } from './types';

/**
 * The Drowned Archive roster (GAME_DESIGN.md §4) and Encounter 1.
 *
 * Enemy abilities are ordinary incantations run through the same resolver as
 * the player's. Enemies don't manage mana or Flux — their limit is AP and
 * cooldowns — so they carry effectively bottomless pools.
 */

export const FLOOD: Incantation = { name: 'Flood', primary: clause('zone', 'water', [], ['gentle', 'imprint', 'far']), links: [] };
/** Short-ranged on purpose: an Acolyte has to wade the channel to reach you. */
export const ARC: Incantation = { name: 'Arc', primary: clause('cone', 'lightning'), links: [] };
export const REDACTION_RAY: Incantation = { name: 'Redaction Ray', primary: clause('beam', 'stone', [], ['potent']), links: [] };

const ENEMY_POOLS = { apMax: 2, manaMax: 99, composure: 99 } as const;

type Placement = { readonly x: number; readonly y: number };

export function addInkling(state: BattleState, at: Placement): Unit {
  return addUnit(state, { ...ENEMY_POOLS, ...at, name: 'Inkling', glyph: 'i', team: 'hostile', maxHp: 5, strike: 2, ai: 'mindless', deathGround: 'ink' });
}

export function addTideAcolyte(state: BattleState, at: Placement): Unit {
  return addUnit(state, {
    ...ENEMY_POOLS,
    ...at,
    name: 'Tide Acolyte',
    glyph: 'a',
    team: 'hostile',
    maxHp: 12,
    strike: 2,
    ai: 'cunning',
    spells: [FLOOD, ARC],
    intentStyles: { s1: 'lock_on' },
  });
}

/** Faces west on arrival; turns toward whatever it fires at. */
export function addArchivistSentinel(state: BattleState, at: Placement): Unit {
  return addUnit(state, {
    ...ENEMY_POOLS,
    ...at,
    name: 'Archivist Sentinel',
    glyph: 's',
    team: 'hostile',
    maxHp: 18,
    strike: 3,
    ai: 'cunning',
    apMax: 3,
    spells: [REDACTION_RAY],
    facing: { dx: -1, dy: 0 },
  });
}

/** Its only trick is Redact (see `actions.ts`), which it channels over two turns. */
export function addBoundTome(state: BattleState, at: Placement): Unit {
  return addUnit(state, { ...ENEMY_POOLS, ...at, name: 'Bound Tome', glyph: 't', team: 'hostile', maxHp: 10, strike: 2, ai: 'cunning', redacts: 'favourite_source' });
}

/** The Warden's push: shove you off your high ground and into the rising water. */
export const UNDERTOW: Incantation = { name: 'Undertow', primary: clause('wave', 'water', [], ['forceful']), links: [] };
/** A lightning beam — ruinous to anyone standing in the flood. */
export const INDEX_BEAM: Incantation = { name: 'Index Beam', primary: clause('beam', 'lightning'), links: [] };

/**
 * The Drowned Lexicon, Warden of the Archive. It redacts every Behavior at once,
 * and its room floods on a clock (see `tide.ts`), which makes its beam worse
 * each round you spend below the water line.
 */
export function addDrownedLexicon(state: BattleState, at: Placement): Unit {
  return addUnit(state, {
    ...ENEMY_POOLS,
    ...at,
    name: 'Drowned Lexicon',
    glyph: 'L',
    team: 'hostile',
    maxHp: 36,
    strike: 3,
    apMax: 3,
    ai: 'cunning',
    spells: [UNDERTOW, INDEX_BEAM],
    redacts: 'behaviors',
  });
}

export const READING_ROOM_MAP = [
  '############',
  '#....F.....#',
  '#..........#',
  '#.=.=..~~..#',
  '#.=.=..~~..#',
  '#......~~..#',
  '#.&&F..~~..#',
  '#.&&...~~..#',
  '#......~~..#',
  '############',
];

/** Balcony at 2, the stair at 1, the flooded floor at 0. */
export const READING_ROOM_ELEVATION = [
  '            ',
  ' 2222222    ',
  ' 2222221    ',
  '            ',
  '            ',
  '            ',
  '            ',
  '            ',
  '            ',
  '            ',
];

export const CHANNEL_TILES = [3, 4, 5, 6, 7, 8].flatMap((y) => [{ x: 7, y }, { x: 8, y }]);

/** Encounter 1 · The Reading Room Floods (GAME_DESIGN.md §7). */
export function readingRoomFloods(grimoire: readonly Incantation[], seed = 'reading-room'): EncounterState {
  const battle = createBattle(READING_ROOM_MAP, seed, READING_ROOM_ELEVATION);
  battle.law = CONDUCTIVE_STACKS;
  const player = addUnit(battle, { name: 'Apostate', glyph: '@', team: 'player', x: 3, y: 5, spells: grimoire });

  addTideAcolyte(battle, { x: 10, y: 4 });
  addTideAcolyte(battle, { x: 9, y: 8 });
  addArchivistSentinel(battle, { x: 10, y: 6 });
  for (const at of [{ x: 1, y: 8 }, { x: 3, y: 8 }, { x: 5, y: 8 }, { x: 6, y: 7 }]) addInkling(battle, at);

  const fixtures: Fixture[] = [
    { id: 'lever', kind: 'lever', label: 'Sluice lever', x: 5, y: 1, used: false, tiles: CHANNEL_TILES },
    { id: 'brazier', kind: 'brazier', label: 'Brazier', x: 4, y: 6, used: false, tiles: [] },
  ];

  return {
    id: 'reading-room-floods',
    name: 'The Reading Room Floods',
    objective: 'Rout: defeat every enemy.',
    goal: { kind: 'rout' },
    tide: null,
    battle,
    player: player.id,
    intents: [],
    fixtures,
    phase: 'player',
    outcome: null,
  };
}
