import type { ClausePath, GroundKind, AirKind, SourceId, StatusId } from '../grammar/types';
import type { Intent } from '../encounter/types';

export type Coord = { readonly x: number; readonly y: number };

export type ResolutionStep = 'strike' | 'afflict' | 'move' | 'shape' | 'settle' | 'echo';

export type ParadoxOutcome = 'none' | 'fizzle' | 'misfire' | 'surge' | 'wild';

export type CastRejection =
  | 'dead'
  | 'frozen'
  | 'no_spell'
  | 'invalid_spell'
  | 'sealed'
  | 'on_cooldown'
  | 'not_enough_ap'
  | 'not_enough_mana'
  | 'out_of_reach'
  | 'no_line_of_sight'
  | 'no_direction'
  | 'out_of_bounds'
  | 'redacted';

export type SealKind = 'one_echo_per_target' | 'generation_limit' | 'tile_once' | 'queue_ceiling';

/**
 * The v2 event stream. The combat log, the Arena's step-through and every
 * test read these — nothing reads simulation internals.
 */
export type TacticsEvent =
  // --- casting and economy ---
  | { kind: 'cast.rejected'; caster: number; slot: string; reason: CastRejection }
  | { kind: 'cast.begun'; caster: number; slot: string; target: Coord; cause: number }
  | { kind: 'cast.paid'; caster: number; ap: number; mana: number; instability: number; strain: number; flux: number }
  | { kind: 'paradox.rolled'; caster: number; chance: number; outcome: ParadoxOutcome; detail: string }
  | { kind: 'cast.completed'; caster: number; cause: number }
  | { kind: 'flux.vented'; unit: number; amount: number; flux: number }

  // --- the queue ---
  | { kind: 'queue.enqueued'; cause: number; path: ClausePath; generation: number; anchor: Coord; reason: string }
  | { kind: 'queue.sealed'; cause: number; path: ClausePath; seal: SealKind; detail: string }
  | { kind: 'queue.skipped'; cause: number; path: ClausePath; reason: 'condition_not_met' | 'consumed_elsewhere'; detail: string }
  /** The queue has picked this clause up; anything it spends (a consumed condition) follows. */
  | { kind: 'clause.resolving'; cause: number; path: ClausePath; generation: number }
  | { kind: 'clause.begun'; cause: number; path: ClausePath; generation: number; source: SourceId; form: string }
  | { kind: 'step'; cause: number; path: ClausePath; step: ResolutionStep }
  | { kind: 'clause.completed'; cause: number; path: ClausePath }

  // --- geometry ---
  | { kind: 'path.traced'; cause: number; path: ClausePath; tiles: Coord[] }
  | { kind: 'footprint'; cause: number; path: ClausePath; tiles: Coord[] }
  | { kind: 'vector.bounced'; cause: number; at: Coord }
  | { kind: 'vector.split'; cause: number; at: Coord }
  | { kind: 'chain.leapt'; cause: number; from: Coord; to: Coord; unit: number }

  // --- effects ---
  | { kind: 'damage'; cause: number | null; source: SourceId | null; unit: number; amount: number; base: number; notes: string[] }
  | { kind: 'healed'; unit: number; amount: number }
  | { kind: 'status.applied'; unit: number; status: StatusId; stacks: number }
  | { kind: 'status.removed'; unit: number; status: StatusId; reason: 'expired' | 'consumed' | 'cleansed' | 'escalated' | 'displaced' }
  | { kind: 'displaced'; unit: number; from: Coord; to: Coord; tiles: number }
  | { kind: 'collided'; unit: number; into: number | 'obstacle'; damage: number }
  | { kind: 'fell'; unit: number; levels: number; into: 'ledge' | 'chasm' }
  | { kind: 'moved'; unit: number; from: Coord; to: Coord; cause: 'stride' | 'slide' }
  | { kind: 'died'; unit: number; cause: number | null }

  // --- terrain ---
  | { kind: 'terrain.created'; at: Coord; layer: 'ground' | 'air'; terrain: GroundKind | AirKind }
  | { kind: 'terrain.removed'; at: Coord; layer: 'ground' | 'air'; terrain: GroundKind | AirKind }
  | { kind: 'terrain.reacted'; at: Coord; source: SourceId; from: GroundKind | AirKind; to: GroundKind | AirKind | null; reaction: string }
  | { kind: 'conducted'; cause: number; tiles: Coord[]; units: number[] }
  | { kind: 'structure.raised'; at: Coord; source: SourceId }
  | { kind: 'structure.fell'; at: Coord }
  | { kind: 'object.damaged'; at: Coord; amount: number; destroyed: boolean }

  // --- persistence and rounds ---
  | { kind: 'persistent.created'; id: number; persistent: 'zone' | 'trap' | 'delayed'; at: Coord; cause: number }
  | { kind: 'persistent.triggered'; id: number; persistent: 'zone' | 'trap' | 'delayed'; at: Coord }
  | { kind: 'persistent.expired'; id: number }
  | { kind: 'round.omen'; round: number }
  | { kind: 'round.ended'; round: number }
  | { kind: 'turn.began'; unit: number }
  | { kind: 'turn.ended'; unit: number }

  // --- encounter ---
  | { kind: 'struck'; unit: number; target: number | null; at: Coord; damage: number }
  | { kind: 'steadied'; unit: number; amount: number; flux: number }
  | { kind: 'interacted'; unit: number; fixture: string; at: Coord; detail: string }
  | { kind: 'redacted'; unit: number; by: number; glyph: string; rounds: number }
  | { kind: 'redaction.lapsed'; unit: number; glyph: string }
  | { kind: 'intent.planned'; intent: Intent }
  | { kind: 'intent.changed'; unit: number; change: 'move_cancelled' | 'redirected' | 'retargeted'; detail: string }
  | { kind: 'intent.cancelled'; unit: number; reason: 'defeated' | 'frozen' | 'shocked' | 'lifted' | 'displaced'; detail: string }
  | { kind: 'intent.executed'; intent: Intent; outcome: 'resolved' | 'channel_started' | 'lost_target' | 'blocked' }
  | { kind: 'phase'; phase: 'player' | 'enemy'; round: number }
  | { kind: 'encounter.ended'; outcome: 'victory' | 'defeat'; round: number; reason: string }
  | { kind: 'tide.rose'; row: number; nextRound: number | null };

export type TacticsEventKind = TacticsEvent['kind'];

export function ofKind<K extends TacticsEventKind>(events: readonly TacticsEvent[], kind: K): Extract<TacticsEvent, { kind: K }>[] {
  return events.filter((e): e is Extract<TacticsEvent, { kind: K }> => e.kind === kind);
}

export function damageTo(events: readonly TacticsEvent[], unit: number): number {
  return ofKind(events, 'damage')
    .filter((e) => e.unit === unit)
    .reduce((sum, e) => sum + e.amount, 0);
}
