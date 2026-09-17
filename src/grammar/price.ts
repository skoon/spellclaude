import { BEHAVIORS, FORMS, INFLECTIONS, SOURCES, TRIGGERS } from './catalog';
import type { Clause, ClausePath, Incantation, LinkedClause } from './types';

export type CostFamily = 'form' | 'source' | 'behavior' | 'inflection' | 'trigger' | 'adjustment';

/** One line of the Folio's cost panel: exactly one chip, or one named rule. */
export interface CostRow {
  readonly path: ClausePath;
  readonly family: CostFamily;
  readonly label: string;
  readonly mana: number;
  readonly instability: number;
}

export interface Price {
  readonly ap: number;
  readonly mana: number;
  readonly instability: number;
  readonly cooldown: number;
  /** Additive: the rows sum to the totals (before the final minimum-mana floor, which has its own row). */
  readonly rows: readonly CostRow[];
}

interface Subtotal {
  mana: number;
  instability: number;
  rows: CostRow[];
}

const ceilHalf = (n: number): number => Math.ceil(n / 2);

function priceClause(clause: Clause, path: ClausePath): Subtotal {
  const rows: CostRow[] = [];
  const push = (family: CostFamily, label: string, mana: number, instability: number): void => {
    rows.push({ path, family, label, mana, instability });
  };

  if (clause.form) push('form', FORMS[clause.form].name, FORMS[clause.form].mana, FORMS[clause.form].instability);
  if (clause.source) push('source', SOURCES[clause.source].name, SOURCES[clause.source].mana, SOURCES[clause.source].instability);
  for (const id of clause.behaviors) push('behavior', BEHAVIORS[id].name, BEHAVIORS[id].mana, BEHAVIORS[id].instability);
  for (const id of clause.inflections) {
    if (id === 'gentle') continue;
    push('inflection', INFLECTIONS[id].name, INFLECTIONS[id].mana, INFLECTIONS[id].instability);
  }

  let mana = rows.reduce((sum, row) => sum + row.mana, 0);
  let instability = rows.reduce((sum, row) => sum + row.instability, 0);

  if (clause.inflections.includes('gentle')) {
    const halved = ceilHalf(mana);
    push('inflection', 'Gentle (half mana)', halved - mana, INFLECTIONS.gentle.instability);
    mana = halved;
    instability += INFLECTIONS.gentle.instability;
  }

  if (instability < 0) {
    push('adjustment', 'Instability floor', 0, -instability);
    instability = 0;
  }
  return { mana, instability, rows };
}

function priceLink(link: LinkedClause, path: ClausePath): Subtotal {
  const rows: CostRow[] = [];
  let mana = 0;
  let instability = 0;

  if (link.trigger) {
    const trigger = TRIGGERS[link.trigger];
    const label = link.trigger === 'after_delay' && link.delay ? `${trigger.name} ${link.delay}` : trigger.name;
    rows.push({ path, family: 'trigger', label, mana: trigger.mana, instability: trigger.instability });
    mana += trigger.mana;
    instability += trigger.instability;
  }

  const clause = priceClause(link.clause, path);
  rows.push(...clause.rows);
  mana += clause.mana;
  instability += clause.instability;

  if (link.condition) {
    // You pay less for something that might not happen.
    const halved = ceilHalf(mana);
    rows.push({ path, family: 'adjustment', label: 'Conditional (half mana)', mana: halved - mana, instability: 0 });
    mana = halved;
  }

  const tax = path.length;
  rows.push({ path, family: 'adjustment', label: path.length > 1 ? 'Nested link' : 'Link', mana: 0, instability: tax });
  instability += tax;

  if (mana < 0) {
    rows.push({ path, family: 'adjustment', label: 'Mana floor', mana: -mana, instability: 0 });
    mana = 0;
  }
  return { mana, instability, rows };
}

function cooldownOf(clause: Clause): { base: number; extra: number } {
  const base = clause.form ? FORMS[clause.form].cooldown : 0;
  const extra =
    clause.behaviors.reduce((sum, id) => sum + BEHAVIORS[id].cooldown, 0) +
    clause.inflections.reduce((sum, id) => sum + INFLECTIONS[id].cooldown, 0);
  return { base, extra };
}

/**
 * Price an incantation (GAME_DESIGN.md §2.8).
 *
 * Every cost is an integer and every row is one chip, so the whole price can
 * be audited by reading the rows top to bottom. There are no multipliers — the
 * only halving rules (Gentle, conditional) appear as their own named rows.
 */
export function priceIncantation(incantation: Incantation): Price {
  const primary = priceClause(incantation.primary, []);
  const rows: CostRow[] = [...primary.rows];
  let mana = primary.mana;
  let instability = primary.instability;

  let maxBase = cooldownOf(incantation.primary).base;
  let extraCooldown = cooldownOf(incantation.primary).extra;

  const visit = (links: readonly LinkedClause[], prefix: number[]): void => {
    links.forEach((link, index) => {
      const path = [...prefix, index];
      const subtotal = priceLink(link, path);
      rows.push(...subtotal.rows);
      mana += subtotal.mana;
      instability += subtotal.instability;
      const cd = cooldownOf(link.clause);
      maxBase = Math.max(maxBase, cd.base);
      extraCooldown += cd.extra;
      visit(link.links, path);
    });
  };
  visit(incantation.links, []);

  if (mana < 1) {
    rows.push({ path: [], family: 'adjustment', label: 'Minimum 1 mana', mana: 1 - mana, instability: 0 });
    mana = 1;
  }

  const formAp = incantation.primary.form ? FORMS[incantation.primary.form].ap : 0;
  const apDelta = incantation.primary.inflections.reduce((sum, id) => sum + INFLECTIONS[id].ap, 0);

  return {
    ap: formAp === 0 ? 0 : Math.max(1, formAp + apDelta),
    mana,
    instability,
    cooldown: maxBase + extraCooldown,
    rows,
  };
}

/** What changes if `after` replaces `before` — shown while a chip is dragged over a slot. */
export interface PriceDiff {
  readonly ap: number;
  readonly mana: number;
  readonly instability: number;
  readonly cooldown: number;
}

export function diffPrices(before: Price, after: Price): PriceDiff {
  return {
    ap: after.ap - before.ap,
    mana: after.mana - before.mana,
    instability: after.instability - before.instability,
    cooldown: after.cooldown - before.cooldown,
  };
}
