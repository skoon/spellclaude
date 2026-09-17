import {
  BEHAVIORS,
  COMPATIBILITY,
  FORMS,
  INFLECTIONS,
  LIMITS,
  SIMULATED_PAIRS,
  SOURCES,
  TRIGGERS,
  compatibilityReason,
} from './catalog';
import type { Clause, ClausePath, Incantation, LinkedClause } from './types';
import { walkLinks } from './types';

export type GrammarErrorCode =
  | 'incomplete'
  | 'too_many_behaviors'
  | 'too_many_inflections'
  | 'duplicate_glyph'
  | 'incompatible_behavior'
  | 'too_many_links'
  | 'too_deep'
  | 'missing_trigger'
  | 'bad_delay'
  | 'trigger_requirement'
  | 'bad_condition'
  | 'primary_only'
  | 'conflicting_inflections';

export interface GrammarIssue {
  readonly code: GrammarErrorCode;
  readonly path: ClausePath;
  readonly message: string;
}

export interface SealedGlyph {
  readonly path: ClausePath;
  readonly label: string;
}

export interface Validation {
  /** Illegal: the spell cannot be prepared. Every problem, not just the first. */
  readonly errors: readonly GrammarIssue[];
  /** Legal but not resolvable in this build. */
  readonly sealed: readonly SealedGlyph[];
  readonly castable: boolean;
}

function checkClause(clause: Clause, path: ClausePath, isPrimary: boolean, errors: GrammarIssue[], sealed: SealedGlyph[]): void {
  const where = isPrimary ? 'The primary clause' : 'This linked clause';

  if (!clause.form) errors.push({ code: 'incomplete', path, message: `${where} needs a Form.` });
  if (!clause.source) errors.push({ code: 'incomplete', path, message: `${where} needs a Source.` });

  if (clause.behaviors.length > LIMITS.behaviorsPerClause) {
    errors.push({ code: 'too_many_behaviors', path, message: `A clause holds at most ${LIMITS.behaviorsPerClause} Behaviors.` });
  }
  if (clause.inflections.length > LIMITS.inflectionsPerClause) {
    errors.push({ code: 'too_many_inflections', path, message: `A clause holds at most ${LIMITS.inflectionsPerClause} Inflections.` });
  }
  if (new Set(clause.behaviors).size !== clause.behaviors.length) {
    errors.push({ code: 'duplicate_glyph', path, message: 'The same Behavior cannot appear twice in one clause.' });
  }
  if (new Set(clause.inflections).size !== clause.inflections.length) {
    errors.push({ code: 'duplicate_glyph', path, message: 'The same Inflection cannot appear twice in one clause.' });
  }

  if (clause.form) {
    for (const behavior of clause.behaviors) {
      if (COMPATIBILITY[clause.form][behavior] !== 'yes') {
        errors.push({ code: 'incompatible_behavior', path, message: compatibilityReason(clause.form, behavior) });
      }
    }
  }

  for (const inflection of clause.inflections) {
    if (!isPrimary && INFLECTIONS[inflection].primaryOnly) {
      errors.push({
        code: 'primary_only',
        path,
        message: `${INFLECTIONS[inflection].name} changes how you cast, so it only belongs on the primary clause — linked clauses cost no AP and resolve on their own.`,
      });
    }
  }
  if (clause.inflections.includes('deliberate') && clause.inflections.includes('sustained')) {
    errors.push({ code: 'conflicting_inflections', path, message: 'A spell cannot be both Deliberate and Sustained.' });
  }
  if (clause.inflections.includes('deliberate') && clause.inflections.includes('swift')) {
    errors.push({ code: 'conflicting_inflections', path, message: 'A spell cannot be both Deliberate and Swift.' });
  }

  // --- sealed in this build ---
  if (clause.form && !FORMS[clause.form].simulated) sealed.push({ path, label: FORMS[clause.form].name });
  if (clause.source && !SOURCES[clause.source].simulated) sealed.push({ path, label: SOURCES[clause.source].name });
  for (const behavior of clause.behaviors) {
    if (!BEHAVIORS[behavior].simulated) {
      sealed.push({ path, label: BEHAVIORS[behavior].name });
    } else if (clause.form && COMPATIBILITY[clause.form][behavior] === 'yes' && !SIMULATED_PAIRS[clause.form]?.includes(behavior)) {
      sealed.push({ path, label: `${BEHAVIORS[behavior].name} on ${FORMS[clause.form].name}` });
    }
  }
  for (const inflection of clause.inflections) {
    if (!INFLECTIONS[inflection].simulated) sealed.push({ path, label: INFLECTIONS[inflection].name });
  }
}

/** Does this clause leave something behind that can move, be struck, or carry a status? */
const persists = (clause: Clause): boolean =>
  clause.form === 'zone' || clause.form === 'wall' || clause.form === 'trap' || clause.form === 'shield' || clause.form === 'summon';

const appliesStatus = (clause: Clause): boolean => clause.source !== null && SOURCES[clause.source].bane !== null;

const dealsDamage = (clause: Clause): boolean =>
  !clause.inflections.includes('gentle') && clause.source !== 'life' && clause.form !== 'shield';

function checkLink(link: LinkedClause, parent: Clause, path: ClausePath, errors: GrammarIssue[], sealed: SealedGlyph[]): void {
  if (!link.trigger) {
    errors.push({ code: 'missing_trigger', path, message: 'A linked clause needs a Trigger.' });
  } else {
    if (!TRIGGERS[link.trigger].simulated) sealed.push({ path, label: TRIGGERS[link.trigger].name });

    if (link.trigger === 'after_delay' && (link.delay === null || link.delay < 1 || link.delay > 3)) {
      errors.push({ code: 'bad_delay', path, message: 'After Delay needs a delay of 1, 2 or 3 rounds.' });
    }
    if (link.trigger === 'on_movement' && !persists(parent) && !appliesStatus(parent)) {
      errors.push({
        code: 'trigger_requirement',
        path,
        message: 'On Movement needs the clause it hangs from to persist (Zone, Wall, Trap, Shield, Summon) or to apply a status.',
      });
    }
    if (link.trigger === 'on_taking_damage' && parent.form !== 'shield' && parent.form !== 'summon' && !appliesStatus(parent)) {
      errors.push({
        code: 'trigger_requirement',
        path,
        message: 'On Taking Damage needs a Shield, a Summon, or a clause that applies a status.',
      });
    }
    if (link.trigger === 'on_death' && !dealsDamage(parent) && parent.form !== 'summon') {
      errors.push({
        code: 'trigger_requirement',
        path,
        message: 'On Death needs the clause it hangs from to deal damage, or to be a Summon (it fires when the construct dies).',
      });
    }
  }

  const condition = link.condition;
  const checksTarget =
    condition?.kind === 'target_status' ||
    condition?.kind === 'target_terrain' ||
    condition?.kind === 'target_is' ||
    condition?.kind === 'target_below_half';
  if (checksTarget && link.trigger === 'on_cast') {
    errors.push({ code: 'bad_condition', path, message: 'On Cast has no target, so it cannot check one.' });
  }

  checkClause(link.clause, path, false, errors, sealed);
}

export function validateIncantation(incantation: Incantation): Validation {
  const errors: GrammarIssue[] = [];
  const sealed: SealedGlyph[] = [];

  checkClause(incantation.primary, [], true, errors, sealed);

  const links = walkLinks(incantation);
  if (links.length > LIMITS.linkedClauses) {
    errors.push({ code: 'too_many_links', path: [], message: `An incantation holds at most ${LIMITS.linkedClauses} linked clauses.` });
  }

  for (const { link, path, depth } of links) {
    if (depth > LIMITS.linkDepth) {
      errors.push({ code: 'too_deep', path, message: `Linked clauses nest at most ${LIMITS.linkDepth} deep.` });
    }
    const parentPath = path.slice(0, -1);
    const parent = parentPath.length === 0 ? incantation.primary : parentClause(incantation, parentPath);
    checkLink(link, parent, path, errors, sealed);
  }

  return { errors, sealed, castable: errors.length === 0 && sealed.length === 0 };
}

function parentClause(incantation: Incantation, path: readonly number[]): Clause {
  let links = incantation.links;
  let clause = incantation.primary;
  for (const index of path) {
    const link = links[index]!;
    clause = link.clause;
    links = link.links;
  }
  return clause;
}
