import type { TacticsEvent } from '../tactics/events';
import type { EncounterState } from './types';

/**
 * Failure-driven hints (GAME_DESIGN.md §8.4): after an action, read what the
 * events show went wrong for the player and name the rule that would have
 * prevented it — "Your Leaping Storm Lance leapt into you. Selective prevents
 * this." Pure: the same events always give the same hints.
 */

export type HintId = 'self_hit' | 'ally_hit' | 'paradox' | 'touched_nothing' | 'wet_fire' | 'stood_in_it' | 'redacted';

export interface Hint {
  readonly id: HintId;
  readonly text: string;
}

const SELECTIVE = 'Selective makes a spell pass through you and your allies.';

export function hintsFor(state: EncounterState, events: readonly TacticsEvent[]): Hint[] {
  const units = state.battle.units;
  const name = (id: number): string => units.find((u) => u.id === id)?.name ?? 'someone';
  const player = units.find((u) => u.id === state.player);
  const allies = new Set(units.filter((u) => u.team === player?.team).map((u) => u.id));

  // Which spell each of the player's casts was.
  const mine = new Map<number, string>();
  for (const e of events) {
    if (e.kind !== 'cast.begun' || e.caster !== state.player) continue;
    const spell = player?.spells.find((s) => s.id === e.slot)?.incantation.name ?? 'spell';
    mine.set(e.cause, spell);
  }

  const hints = new Map<HintId, string>();
  const add = (id: HintId, text: string) => {
    if (!hints.has(id)) hints.set(id, text);
  };

  for (const e of events) {
    switch (e.kind) {
      case 'damage': {
        const spell = e.cause !== null ? mine.get(e.cause) : undefined;
        if (spell && e.unit === state.player) add('self_hit', `Your ${spell} hit you. ${SELECTIVE}`);
        else if (spell && allies.has(e.unit)) add('ally_hit', `Your ${spell} hit the ${name(e.unit)}. ${SELECTIVE}`);
        if (spell && e.notes.some((n) => n.startsWith('wet halves fire'))) add('wet_fire', 'Wet halves fire damage. Lightning deals +2 to Wet targets instead.');
        if (e.cause === null && e.unit === state.player && (e.notes.includes('flames') || e.notes.includes('charged ground'))) {
          add('stood_in_it', `You started your turn on ${e.notes.includes('flames') ? 'flames' : 'charged ground'}. The ground hurts whoever starts a turn on it: move off before you end yours.`);
        }
        break;
      }
      case 'paradox.rolled':
        if (e.caster === state.player && e.outcome !== 'none') {
          add('paradox', `Paradox (${e.outcome}): your Flux ran too high for your Composure. Steady sheds 3 Flux for 1 AP, and a different spell avoids repetition strain.`);
        }
        break;
      case 'redacted':
        if (e.unit === state.player) {
          add('redacted', `The ${name(e.by)} struck ${e.glyph} from your grimoire for two turns. A channel breaks if you Shock, push or Lift its author first.`);
        }
        break;
      default:
        break;
    }
  }

  // A cast of yours that changed nothing at all: nothing happened between its beginning and its end.
  for (const [cause, spell] of mine) {
    const begun = events.findIndex((e) => e.kind === 'cast.begun' && e.cause === cause);
    const completed = events.findIndex((e) => e.kind === 'cast.completed' && e.cause === cause);
    const during = events.slice(begun + 1, completed < 0 ? undefined : completed);
    const fizzled = during.some((e) => e.kind === 'paradox.rolled' && e.outcome === 'fizzle');
    if (!fizzled && !during.some((e) => EFFECTS.has(e.kind))) {
      add('touched_nothing', `Your ${spell} touched nothing. A thrown spell flies straight on and stops at the first thing in its way; the preview shows where before you cast.`);
    }
  }

  return [...hints].map(([id, text]) => ({ id, text }));
}

/** Event kinds that mean a spell changed something on the board. */
const EFFECTS: ReadonlySet<TacticsEvent['kind']> = new Set([
  'damage',
  'healed',
  'displaced',
  'status.applied',
  'terrain.created',
  'terrain.reacted',
  'persistent.created',
  'structure.raised',
  'object.damaged',
]);
