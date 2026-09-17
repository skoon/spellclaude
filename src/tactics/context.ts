import { Rng } from '../core/rng';
import type { TacticsEvent } from './events';
import type { BattleState } from './types';

/**
 * What every v2 rule function receives: the state it may mutate, and a sink
 * for the events describing what it did. Randomness is derived from the
 * battle seed plus a label, so it never depends on call order.
 */
export interface Ctx {
  readonly state: BattleState;
  readonly emit: (event: TacticsEvent) => void;
  /** Deterministic stream for one named decision, e.g. `paradox:12`. */
  readonly rng: (label: string) => Rng;
}

export function makeCtx(state: BattleState, sink: TacticsEvent[] = []): { ctx: Ctx; events: TacticsEvent[] } {
  const ctx: Ctx = {
    state,
    emit: (event) => {
      sink.push(event);
    },
    rng: (label) => new Rng(`${state.seed}::${label}`),
  };
  return { ctx, events: sink };
}
