import { APOSTATE } from '../grammar/catalog';
import { describeIncantation, generateName, type Description } from '../grammar/describe';
import { lintIncantation, paradoxChance, type LintNote } from '../grammar/lint';
import { diffPrices, priceIncantation, type Price, type PriceDiff } from '../grammar/price';
import type {
  BehaviorId,
  Clause,
  ClausePath,
  Condition,
  FormId,
  Incantation,
  InflectionId,
  LinkedClause,
  SourceId,
  TriggerId,
} from '../grammar/types';
import { emptyClause, pathKey } from '../grammar/types';
import { validateIncantation, type GrammarIssue, type Validation } from '../grammar/validate';

/**
 * The Scriptorium's editing model: pure functions from one incantation to the
 * next. The UI never mutates a spell; every drag, drop, keypress and reorder
 * is one of these, which is what makes undo, previews and "what would this
 * chip cost" free.
 */

export type Glyph =
  | { readonly family: 'form'; readonly id: FormId }
  | { readonly family: 'source'; readonly id: SourceId }
  | { readonly family: 'behavior'; readonly id: BehaviorId }
  | { readonly family: 'inflection'; readonly id: InflectionId }
  | { readonly family: 'trigger'; readonly id: TriggerId };

export interface Analysis {
  readonly name: string;
  readonly generatedName: string;
  readonly validation: Validation;
  readonly price: Price;
  readonly description: Description;
  readonly lint: readonly LintNote[];
  /** Paradox chance for a cast from zero Flux. */
  readonly paradoxAtRest: number;
}

export function analyze(incantation: Incantation): Analysis {
  const price = priceIncantation(incantation);
  const generatedName = generateName(incantation);
  return {
    name: incantation.name ?? generatedName,
    generatedName,
    validation: validateIncantation(incantation),
    price,
    description: describeIncantation(incantation),
    lint: lintIncantation(incantation),
    paradoxAtRest: paradoxChance(price.instability, APOSTATE.composure),
  };
}

export const blankIncantation = (): Incantation => ({ name: null, primary: emptyClause(), links: [] });

// ---------------------------------------------------------- clause editing

function mapClause(incantation: Incantation, path: ClausePath, f: (clause: Clause) => Clause): Incantation {
  if (path.length === 0) return { ...incantation, primary: f(incantation.primary) };
  return { ...incantation, links: mapLinks(incantation.links, path, (link) => ({ ...link, clause: f(link.clause) })) };
}

function mapLinks(links: readonly LinkedClause[], path: ClausePath, f: (link: LinkedClause) => LinkedClause): LinkedClause[] {
  const [head, ...rest] = path;
  return links.map((link, index) => {
    if (index !== head) return link;
    return rest.length === 0 ? f(link) : { ...link, links: mapLinks(link.links, rest, f) };
  });
}

function mapLink(incantation: Incantation, path: ClausePath, f: (link: LinkedClause) => LinkedClause): Incantation {
  if (path.length === 0) throw new Error('The primary clause has no trigger or condition');
  return { ...incantation, links: mapLinks(incantation.links, path, f) };
}

/**
 * Put a glyph into a clause. Forms, Sources and Triggers replace what was
 * there; Behaviors and Inflections are added. Placing a glyph the clause
 * already holds is a no-op.
 */
export function placeGlyph(incantation: Incantation, path: ClausePath, glyph: Glyph): Incantation {
  switch (glyph.family) {
    case 'form':
      return mapClause(incantation, path, (c) => ({ ...c, form: glyph.id }));
    case 'source':
      return mapClause(incantation, path, (c) => ({ ...c, source: glyph.id }));
    case 'behavior':
      return mapClause(incantation, path, (c) => (c.behaviors.includes(glyph.id) ? c : { ...c, behaviors: [...c.behaviors, glyph.id] }));
    case 'inflection':
      return mapClause(incantation, path, (c) => (c.inflections.includes(glyph.id) ? c : { ...c, inflections: [...c.inflections, glyph.id] }));
    case 'trigger':
      return mapLink(incantation, path, (link) => ({
        ...link,
        trigger: glyph.id,
        delay: glyph.id === 'after_delay' ? (link.delay ?? 1) : null,
      }));
  }
}

export function removeGlyph(incantation: Incantation, path: ClausePath, glyph: Glyph): Incantation {
  switch (glyph.family) {
    case 'form':
      return mapClause(incantation, path, (c) => (c.form === glyph.id ? { ...c, form: null } : c));
    case 'source':
      return mapClause(incantation, path, (c) => (c.source === glyph.id ? { ...c, source: null } : c));
    case 'behavior':
      return mapClause(incantation, path, (c) => ({ ...c, behaviors: c.behaviors.filter((b) => b !== glyph.id) }));
    case 'inflection':
      return mapClause(incantation, path, (c) => ({ ...c, inflections: c.inflections.filter((i) => i !== glyph.id) }));
    case 'trigger':
      return mapLink(incantation, path, (link) => (link.trigger === glyph.id ? { ...link, trigger: null, delay: null } : link));
  }
}

export function setDelay(incantation: Incantation, path: ClausePath, delay: number): Incantation {
  return mapLink(incantation, path, (link) => ({ ...link, delay }));
}

export function setCondition(incantation: Incantation, path: ClausePath, condition: Condition | null): Incantation {
  return mapLink(incantation, path, (link) => ({ ...link, condition }));
}

export function rename(incantation: Incantation, name: string): Incantation {
  const trimmed = name.trim();
  return { ...incantation, name: trimmed.length === 0 ? null : trimmed };
}

// ------------------------------------------------------------ link editing

const newLink = (): LinkedClause => ({ trigger: 'on_impact', delay: null, condition: null, clause: emptyClause(), links: [] });

/** Add a linked clause under the primary (`[]`) or under an existing link. */
export function addLink(incantation: Incantation, parent: ClausePath): Incantation {
  if (parent.length === 0) return { ...incantation, links: [...incantation.links, newLink()] };
  return mapLink(incantation, parent, (link) => ({ ...link, links: [...link.links, newLink()] }));
}

export function removeLink(incantation: Incantation, path: ClausePath): Incantation {
  const parent = path.slice(0, -1);
  const index = path[path.length - 1]!;
  if (parent.length === 0) return { ...incantation, links: incantation.links.filter((_, i) => i !== index) };
  return mapLink(incantation, parent, (link) => ({ ...link, links: link.links.filter((_, i) => i !== index) }));
}

/**
 * Move a linked clause among its siblings. Order is resolution order, so this
 * is a real rules change, not cosmetics — the Folio updates to show it.
 */
export function moveLink(incantation: Incantation, path: ClausePath, toIndex: number): Incantation {
  const parent = path.slice(0, -1);
  const from = path[path.length - 1]!;
  const reorder = (links: readonly LinkedClause[]): LinkedClause[] => {
    const next = [...links];
    const [moved] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, moved!);
    return next;
  };
  if (parent.length === 0) return { ...incantation, links: reorder(incantation.links) };
  return mapLink(incantation, parent, (link) => ({ ...link, links: reorder(link.links) }));
}

// --------------------------------------------------------- drop previews

export interface DropPreview {
  /** False when the glyph cannot go here at all. */
  readonly allowed: boolean;
  /** Why not — or, when allowed, a problem it would introduce. */
  readonly reason: string | null;
  readonly diff: PriceDiff;
  readonly paradoxBefore: number;
  readonly paradoxAfter: number;
}

const issueKey = (issue: GrammarIssue): string => `${issue.code}|${pathKey(issue.path)}|${issue.message}`;

/**
 * What would happen if this glyph were dropped here — computed while it is
 * still being dragged, so the slot can say "+2 mana, Paradox 0% → 10%" or
 * "Bounce cannot attach to a Cone" before the player lets go.
 */
export function previewDrop(incantation: Incantation, path: ClausePath, glyph: Glyph): DropPreview {
  const before = analyze(incantation);
  const next = placeGlyph(incantation, path, glyph);
  const after = analyze(next);

  const known = new Set(before.validation.errors.map(issueKey));
  const introduced = after.validation.errors.filter((e) => !known.has(issueKey(e)) && e.code !== 'incomplete');
  const hardBlock = introduced.find(
    (e) =>
      e.code === 'incompatible_behavior' ||
      e.code === 'too_many_behaviors' ||
      e.code === 'too_many_inflections' ||
      e.code === 'primary_only' ||
      e.code === 'conflicting_inflections',
  );

  return {
    allowed: hardBlock === undefined && JSON.stringify(next) !== JSON.stringify(incantation),
    reason: hardBlock?.message ?? introduced[0]?.message ?? null,
    diff: diffPrices(before.price, after.price),
    paradoxBefore: before.paradoxAtRest,
    paradoxAfter: after.paradoxAtRest,
  };
}
