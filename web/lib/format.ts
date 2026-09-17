import { SOURCES, STATUS_NAMES, TERRAIN_NAMES, type BattleState, type TacticsEvent } from '@engine/api';

const who = (state: BattleState, id: number): string => state.units.find((u) => u.id === id)?.name ?? `unit ${id}`;
const at = (c: { x: number; y: number }): string => `(${c.x},${c.y})`;

/**
 * Narrate one event, or `null` for bookkeeping the log shouldn't show.
 * The arena log is built only from events — if something happened and isn't
 * narrated, that is a missing event, not a rendering choice.
 */
export function narrate(state: BattleState, event: TacticsEvent): string | null {
  switch (event.kind) {
    case 'cast.rejected':
      return `Cannot cast: ${event.reason.replaceAll('_', ' ')}.`;
    case 'cast.begun': {
      const caster = state.units.find((u) => u.id === event.caster);
      const slot = caster?.spells.find((sp) => sp.id === event.slot);
      return `${who(state, event.caster)} casts ${slot?.incantation.name ?? 'a spell'} at ${at(event.target)}.`;
    }
    case 'cast.paid':
      // Enemies don't manage mana or Flux; only your own costs are worth reading.
      if (state.units.find((u) => u.id === event.caster)?.ai) return null;
      return `Paid ${event.ap} AP and ${event.mana} mana; Flux now ${event.flux}${event.strain ? ` (strain +${event.strain})` : ''}.`;
    case 'paradox.rolled':
      return event.outcome === 'none' ? null : `Paradox — ${event.outcome}: ${event.detail}`;
    case 'clause.begun':
      return `${event.path.length === 0 ? 'Primary clause' : `Linked clause ${event.path.map((i) => i + 1).join('.')}`}: ${SOURCES[event.source].name} ${event.form}${event.generation > 0 ? ` (generation ${event.generation})` : ''}.`;
    case 'queue.skipped':
      return event.reason === 'condition_not_met'
        ? `Linked clause ${event.path.map((i) => i + 1).join('.')} holds back — its condition isn't met.`
        : `Linked clause ${event.path.map((i) => i + 1).join('.')} fizzles — ${event.detail}.`;
    case 'queue.sealed':
      return `Seal (${event.seal.replaceAll('_', ' ')}): ${event.detail}.`;
    case 'vector.bounced':
      return `Ricochets at ${at(event.at)}.`;
    case 'vector.split':
      return `Splinters at ${at(event.at)}.`;
    case 'chain.leapt':
      return `Arc leaps to ${who(state, event.unit)}.`;
    case 'damage':
      return `${who(state, event.unit)} takes ${event.amount}${event.source ? ` ${event.source}` : ''}${event.notes.length ? ` (${event.notes.join(', ')})` : ''}.`;
    case 'healed':
      return `${who(state, event.unit)} heals ${event.amount}.`;
    case 'status.applied':
      return `${who(state, event.unit)} is ${STATUS_NAMES[event.status]}${event.stacks > 1 ? ` ×${event.stacks}` : ''}.`;
    case 'status.removed':
      return event.reason === 'expired' ? null : `${who(state, event.unit)} loses ${STATUS_NAMES[event.status]} (${event.reason}).`;
    case 'displaced':
      return `${who(state, event.unit)} is pushed ${event.tiles} to ${at(event.to)}.`;
    case 'collided':
      return `${who(state, event.unit)} slams into ${event.into === 'obstacle' ? 'an obstacle' : who(state, event.into)} for ${event.damage}.`;
    case 'fell':
      return event.into === 'chasm' ? `${who(state, event.unit)} goes over the edge.` : `${who(state, event.unit)} falls ${event.levels} level${event.levels > 1 ? 's' : ''}.`;
    case 'moved':
      return event.cause === 'slide' ? `${who(state, event.unit)} slides to ${at(event.to)}.` : null;
    case 'died':
      return `${who(state, event.unit)} is destroyed.`;
    case 'terrain.reacted':
      return `${at(event.at)}: ${TERRAIN_NAMES[event.from]} + ${SOURCES[event.source].name} → ${event.to ? TERRAIN_NAMES[event.to] : 'nothing'} (${event.reaction}).`;
    case 'conducted':
      if (event.units.length === 0) return null;
      return `Current floods ${event.tiles.length} tiles, catching ${event.units.length}.`;
    case 'structure.raised':
      return `A wall rises at ${at(event.at)}.`;
    case 'structure.fell':
      return `A wall falls at ${at(event.at)}.`;
    case 'object.damaged':
      return event.destroyed ? `Cover at ${at(event.at)} is destroyed.` : `Cover at ${at(event.at)} takes ${event.amount}.`;
    case 'persistent.created':
      return event.persistent === 'trap' ? `A snare is hidden at ${at(event.at)}.` : event.persistent === 'delayed' ? `Something waits at ${at(event.at)}.` : `A field settles at ${at(event.at)}.`;
    case 'persistent.triggered':
      return event.persistent === 'trap' ? `The snare at ${at(event.at)} springs.` : event.persistent === 'delayed' ? `The delay at ${at(event.at)} elapses.` : null;
    case 'round.omen':
      return `— Round ${event.round} begins —`;
    case 'struck':
      return event.target === null ? `${who(state, event.unit)} strikes at ${at(event.at)} and hits nothing.` : null;
    case 'steadied':
      return `${who(state, event.unit)} steadies: −${event.amount} Flux (now ${event.flux}).`;
    case 'interacted':
      return event.detail;
    case 'redacted':
      return `${who(state, event.by)} redacts ${event.glyph} from ${who(state, event.unit)}'s grimoire for ${event.rounds} turns.`;
    case 'redaction.lapsed':
      return `${who(state, event.unit)} can use ${event.glyph} again.`;
    case 'intent.executed':
      return event.outcome === 'channel_started'
        ? `${who(state, event.intent.unit)} begins channelling.`
        : event.outcome === 'lost_target'
          ? `${who(state, event.intent.unit)} loses its target.`
          : event.outcome === 'blocked'
            ? `${who(state, event.intent.unit)} can't carry out its intent.`
            : null;
    case 'intent.cancelled':
      return `Intent cancelled — ${event.detail}`;
    case 'intent.changed':
      return event.detail;
    case 'phase':
      return event.phase === 'enemy' ? '— Enemy turn —' : null;
    case 'encounter.ended':
      return event.outcome === 'victory' ? 'The room falls silent. Victory.' : 'The Apostate falls.';
    default:
      return null;
  }
}
