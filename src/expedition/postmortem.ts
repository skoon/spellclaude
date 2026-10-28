import type { EncounterState } from '../encounter/types';
import type { TacticsEvent } from '../tactics/events';
import { GENERIC_NOTE, MARGINAL_NOTES } from './content';
import type { PostMortem } from './types';

/**
 * The Post-Mortem (GAME_DESIGN.md §4.6): the exact chain that ended the run.
 *
 * A death by spell carries its Cause, so the chain is that cast from
 * `cast.begun` to `cast.completed` — every clause and step, replayable. A
 * death with no Cause (a Basic Strike, burning, standing in flames) is the
 * blow itself.
 */
export function postMortem(encounter: EncounterState, events: readonly TacticsEvent[]): PostMortem {
  const ward = encounter.goal.kind === 'protect' ? encounter.goal.ward : null;
  const wardFell = ward !== null && !encounter.battle.units.find((u) => u.id === ward)?.alive;
  const lost = wardFell ? ward : encounter.player;
  const name = (id: number): string => encounter.battle.units.find((u) => u.id === id)?.name ?? `unit ${id}`;
  const diedAt = events.findIndex((e) => e.kind === 'died' && e.unit === lost);
  const base = { round: encounter.battle.round, encounter: encounter.name };
  const victim = lost === encounter.player ? 'you' : `the ${name(lost)}`;

  if (diedAt < 0) {
    return { ...base, killer: null, cause: `The fight was lost, but ${victim} did not fall in this turn's events.`, chain: [], note: GENERIC_NOTE };
  }
  const died = events[diedAt] as Extract<TacticsEvent, { kind: 'died' }>;

  if (died.cause !== null) {
    const begun = events.findIndex((e) => e.kind === 'cast.begun' && e.cause === died.cause);
    const completed = events.findIndex((e) => e.kind === 'cast.completed' && e.cause === died.cause);
    const cast = events[begun] as Extract<TacticsEvent, { kind: 'cast.begun' }> | undefined;
    const killer = cast ? name(cast.caster) : null;
    const spell = cast ? encounter.battle.units.find((u) => u.id === cast.caster)?.spells.find((s) => s.id === cast.slot)?.incantation.name : null;
    return {
      ...base,
      killer,
      cause: `${killer ?? 'A spell'}${spell ? `'s ${spell}` : ''} killed ${victim}.`,
      chain: events.slice(Math.max(0, begun), (completed >= 0 ? completed : diedAt) + 1),
      note: (killer && MARGINAL_NOTES[killer]) || GENERIC_NOTE,
    };
  }

  let blow = -1;
  for (let i = diedAt - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.kind === 'damage' && e.unit === lost) {
      blow = i;
      break;
    }
  }
  const damage = events[blow] as Extract<TacticsEvent, { kind: 'damage' }> | undefined;
  const struck = events.slice(blow, diedAt + 1).find((e): e is Extract<TacticsEvent, { kind: 'struck' }> => e.kind === 'struck' && e.target === lost);
  const killer = struck ? name(struck.unit) : null;
  const how = struck ? `${killer} struck ${victim} down.` : damage ? `${victim[0]!.toUpperCase()}${victim.slice(1)} succumbed to ${damage.notes[0] ?? damage.source ?? 'wounds'}.` : `${victim} fell.`;
  return {
    ...base,
    killer,
    cause: how,
    chain: blow >= 0 ? events.slice(blow, diedAt + 1) : [died],
    note: (killer && MARGINAL_NOTES[killer]) || GENERIC_NOTE,
  };
}
