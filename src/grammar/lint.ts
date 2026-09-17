import { APOSTATE, LIMITS } from './catalog';
import { STATUS_NAMES } from './describe';
import { priceIncantation } from './price';
import type { ClausePath, Incantation, LinkedClause } from './types';
import { walkLinks } from './types';

export type LintSeverity = 'warning' | 'info';

export interface LintNote {
  readonly severity: LintSeverity;
  readonly path: ClausePath;
  readonly message: string;
}

/** Paradox chance for a cast that ends at `flux`, per GAME_DESIGN.md §2.8. */
export function paradoxChance(fluxAfterCast: number, composure: number = APOSTATE.composure): number {
  const over = fluxAfterCast - composure;
  if (over <= 0) return 0;
  return Math.min(LIMITS.paradoxCap, Math.round(over * LIMITS.paradoxPerPoint * 100) / 100);
}

function withoutLink(incantation: Incantation, target: readonly number[]): Incantation {
  const strip = (links: readonly LinkedClause[], prefix: number[]): LinkedClause[] =>
    links
      .map((link, index) => ({ link, path: [...prefix, index] }))
      .filter(({ path }) => path.join('.') !== target.join('.'))
      .map(({ link, path }) => ({ ...link, links: strip(link.links, path) }));
  return { ...incantation, links: strip(incantation.links, []) };
}

/**
 * Warnings about legal spells that probably don't do what the player hopes.
 * Errors belong to `validateIncantation`; lint never blocks anything.
 */
export function lintIncantation(incantation: Incantation): LintNote[] {
  const notes: LintNote[] = [];
  const clauses = [
    { clause: incantation.primary, path: [] as number[], link: null as LinkedClause | null },
    ...walkLinks(incantation).map(({ link, path }) => ({ clause: link.clause, path, link })),
  ];

  for (const { clause, path, link } of clauses) {
    if (!clause.form || !clause.source) continue;

    const selective = clause.inflections.includes('selective');
    // Self-origin shapes (beam, cone, wave) and plain thrown shots never double back
    // onto their origin; areas, traps, and anything that ricochets, splits or leaps can.
    const riskyShape =
      clause.behaviors.some((b) => b === 'chain' || b === 'bounce' || b === 'split') ||
      clause.form === 'zone' ||
      clause.form === 'trap' ||
      clause.form === 'wall';
    if (!selective && riskyShape) {
      notes.push({
        severity: 'warning',
        path,
        message: 'This can hit you and your allies. Selective (+1 mana) prevents it.',
      });
    }

    if (clause.inflections.includes('gentle') && clause.inflections.includes('potent')) {
      notes.push({ severity: 'warning', path, message: 'Potent does nothing on a Gentle clause, which deals no damage.' });
    }

    if (clause.source === 'water' && !clause.inflections.includes('gentle') && clause.inflections.includes('potent')) {
      notes.push({ severity: 'info', path, message: 'Water has −3 potency; Potent spends 2 mana to reach barely-there damage.' });
    }

    if (link?.trigger === 'on_impact' && link.condition?.kind === 'target_status') {
      notes.push({
        severity: 'info',
        path,
        message: `Conditions see the target the instant before the hit lands, so this only fires if it was already ${STATUS_NAMES[link.condition.status]}.`,
      });
    }
  }

  const price = priceIncantation(incantation);
  const chance = paradoxChance(price.instability);
  if (chance > 0) {
    let advice = '';
    for (const { path } of walkLinks(incantation)) {
      const lighter = priceIncantation(withoutLink(incantation, path));
      if (lighter.instability <= APOSTATE.composure) {
        advice = ` Removing linked clause ${path.map((i) => i + 1).join('.')} brings instability to ${lighter.instability} with no Paradox.`;
        break;
      }
    }
    notes.push({
      severity: 'warning',
      path: [],
      message: `Instability ${price.instability} is over your Composure of ${APOSTATE.composure}: ${Math.round(chance * 100)}% Paradox even from zero Flux.${advice}`,
    });
  }

  return notes;
}
