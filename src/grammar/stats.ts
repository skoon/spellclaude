import { FORMS, SOURCES } from './catalog';
import type { Clause } from './types';

/**
 * The resolved numbers a clause carries into play, after its Source, Behaviors
 * and Inflections have adjusted its Form. Shared by the description generator
 * and the resolver so a sentence can never promise a different number than the
 * board delivers.
 */
export interface ClauseStats {
  readonly potency: number;
  readonly reach: number;
  /** Zone radius, Wave half-width, Wall half-length, Trap trigger radius. */
  readonly radius: number;
  /** Beam length, Cone depth, Wave travel — same as `reach` for self-origin Forms. */
  readonly length: number;
  readonly duration: number;
  readonly push: number;
  readonly gentle: boolean;
  readonly selective: boolean;
  readonly imprint: boolean;
}

export interface StatsOptions {
  /** A Consuming condition was satisfied: +3 potency. */
  readonly consumed?: boolean;
}

export function clauseStats(clause: Clause, options: StatsOptions = {}): ClauseStats {
  const has = (id: Clause['inflections'][number]): boolean => clause.inflections.includes(id);
  const form = clause.form ? FORMS[clause.form] : null;
  const source = clause.source ? SOURCES[clause.source] : null;
  const gentle = has('gentle');
  const wide = has('wide');

  // A shield's potency is how much it absorbs; the Source flavours the shield, it doesn't thicken it.
  let potency = (form?.potency ?? 0) + (clause.form === 'shield' ? 0 : (source?.potency ?? 0));
  if (has('potent')) potency += 3;
  if (options.consumed) potency += 3;
  if (clause.behaviors.includes('home')) potency -= 1;
  potency = gentle ? 0 : Math.max(0, potency);

  const reach = (form?.reach ?? 0) + (has('far') ? 2 : 0);

  let radius = 0;
  let length = reach;
  switch (clause.form) {
    case 'zone':
      radius = 1 + (wide ? 1 : 0);
      break;
    case 'wave':
      radius = 1 + (wide ? 1 : 0);
      break;
    case 'wall':
      radius = 1 + (wide ? 1 : 0);
      break;
    case 'trap':
      radius = wide ? 1 : 0;
      break;
    case 'beam':
    case 'cone':
      length = reach + (wide ? 1 : 0);
      break;
    default:
      break;
  }

  const formPush = form?.push ?? 0;
  const windPush = clause.source === 'wind' ? 1 : 0;
  const push = Math.max(formPush, windPush) + (has('forceful') ? 1 : 0);

  return {
    potency,
    reach,
    radius,
    length,
    duration: (form?.duration ?? 0) + (has('enduring') ? 1 : 0),
    push,
    gentle,
    selective: has('selective'),
    imprint: has('imprint'),
  };
}
