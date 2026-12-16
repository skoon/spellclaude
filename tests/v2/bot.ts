import { previewCast } from '../../src/api/preview';
import { spellStatuses } from '../../src/api/encounter';
import { choices } from '../../src/expedition/map';
import { reachable } from '../../src/encounter/paths';
import {
  chooseDiscovery,
  encounterAction,
  enterNode,
  leaveScriptorium,
  restAtScriptorium,
  skipMarginNote,
  takeLoot,
  leaveMerchant,
  chooseCache,
  type RunStep,
} from '../../src/expedition/session';
import { SATCHEL_LIMIT } from '../../src/expedition/inventory';
import type { Session } from '../../src/expedition/types';
import type { Coord } from '../../src/tactics/events';

/**
 * A greedy test player: casts whatever its own preview says hurts enemies
 * most, walks toward the nearest one when nothing reaches, and takes every
 * reward. It exists to drive whole runs through the API, not to play well.
 */

const must = (step: RunStep, what: string): Session => {
  if (step.rejection) throw new Error(`${what} refused: ${step.rejection}`);
  return step.session;
};

const distance = (a: Coord, b: Coord): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** One player turn: cast while something good is castable, otherwise close in, then end the turn. */
export function playTurn(session: Session): Session {
  let current = session;
  for (let guard = 0; guard < 8; guard++) {
    const encounter = current.run!.encounter!;
    if (encounter.phase !== 'player') return current;
    const me = encounter.battle.units.find((u) => u.id === encounter.player)!;
    const foes = encounter.battle.units.filter((u) => u.alive && u.team === 'hostile');
    if (foes.length === 0) return current;

    let best: { slot: string; target: Coord; score: number } | null = null;
    for (const spell of spellStatuses(encounter)) {
      if (spell.unavailable) continue;
      for (const foe of foes) {
        const preview = previewCast(encounter.battle, me.id, spell.slot, foe);
        if (!preview.ok) continue;
        const score = preview.units.reduce((sum, u) => sum + (u.friendly ? -2 * u.damage : u.damage + (u.dies ? 5 : 0)), 0);
        if (score > 0 && (!best || score > best.score)) best = { slot: spell.slot, target: { x: foe.x, y: foe.y }, score };
      }
    }
    if (best) {
      current = must(encounterAction(current, { kind: 'cast', slot: best.slot, target: best.target, options: { forceParadox: 'none' } }), 'cast');
      continue;
    }

    const adjacent = foes.find((f) => distance(f, me) === 1);
    if (adjacent && me.ap >= 1) {
      current = must(encounterAction(current, { kind: 'strike', target: { x: adjacent.x, y: adjacent.y } }), 'strike');
      continue;
    }
    if (me.ap >= 1 && !me.statuses.shocked && !me.statuses.rooted && !me.statuses.frozen && !me.statuses.lifted) {
      const nearest = Math.min(...foes.map((f) => distance(f, me)));
      let path: Coord[] | null = null;
      for (const route of reachable(encounter.battle, me).values()) {
        const end = route[route.length - 1]!;
        const d = Math.min(...foes.map((f) => distance(f, end)));
        if (d < nearest && (!path || d < Math.min(...foes.map((f) => distance(f, path![path!.length - 1]!))))) path = route;
      }
      if (path) {
        current = must(encounterAction(current, { kind: 'stride', path }), 'stride');
        continue;
      }
    }
    break;
  }
  if (current.run!.encounter!.phase !== 'player') return current;
  return must(encounterAction(current, { kind: 'end_turn' }), 'end turn');
}

export interface RunReport {
  readonly session: Session;
  readonly outcome: 'victory' | 'defeat' | 'stalled';
  readonly path: string[];
  readonly hpAfterFights: number[];
}

/** Prefer a kind of node not visited yet, so a run passes through every screen it can. */
export function varied(session: Session): string {
  const run = session.run!;
  const seen = new Set(run.visited.map((id) => run.map.nodes.find((n) => n.id === id)!.kind));
  const options = choices(run.map, run.position);
  return (options.find((n) => !seen.has(n.kind)) ?? options[0]!).id;
}

/** Fight everything, rest at every Scriptorium, take the first Discovery option and the first cached glyph, buy nothing. `pick` chooses the route. */
export function playExpedition(start: Session, pick: (session: Session) => string = (s) => choices(s.run!.map, s.run!.position)[0]!.id, maxTurns = 800): RunReport {
  let session = start;
  const hpAfterFights: number[] = [];
  for (let turn = 0; turn < maxTurns; turn++) {
    const run = session.run!;
    switch (run.stage.kind) {
      case 'over':
        return { session, outcome: run.stage.outcome, path: run.visited, hpAfterFights };
      case 'map':
        session = must(enterNode(session, pick(session)), 'enter node');
        break;
      case 'encounter':
        session = playTurn(session);
        if (session.run!.stage.kind !== 'encounter') hpAfterFights.push(session.run!.hp);
        break;
      case 'loot': {
        const overflow = run.satchel.length + run.stage.glyphs.length - SATCHEL_LIMIT;
        const dismantle = Array.from({ length: Math.max(0, overflow) }, (_, i) => i);
        session = must(takeLoot(session, dismantle), 'take loot');
        break;
      }
      case 'margin_note':
        session = must(skipMarginNote(session), 'skip margin note');
        break;
      case 'discovery':
        session = must(chooseDiscovery(session, 0), 'discovery');
        break;
      case 'scriptorium':
        session = must(run.stage.rested ? leaveScriptorium(session) : restAtScriptorium(session), 'scriptorium');
        break;
      case 'merchant':
        session = must(leaveMerchant(session), 'leave merchant');
        break;
      case 'cache':
        session = must(chooseCache(session, 0), 'cache');
        break;
    }
  }
  return { session, outcome: 'stalled', path: session.run!.visited, hpAfterFights };
}
