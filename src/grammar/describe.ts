import { BEHAVIORS, FORMS, FORM_NOUN_OVERRIDES, SOURCES, TRIGGERS } from './catalog';
import { clauseStats, type ClauseStats } from './stats';
import type {
  Clause,
  ClausePath,
  Condition,
  Incantation,
  LinkedClause,
  SourceId,
  StatusId,
  TerrainTag,
  TriggerId,
} from './types';

/**
 * Generated spell descriptions.
 *
 * A spell is a sentence in a grammar, so the game can always say what it does
 * in words. Every number here comes from `clauseStats`, the same function the
 * resolver uses — the sentence cannot promise something the board won't do.
 */

export interface DescribedClause {
  readonly path: ClausePath;
  readonly text: string;
}

export interface Description {
  readonly clauses: readonly DescribedClause[];
  readonly text: string;
}

export const STATUS_NAMES: Readonly<Record<StatusId, string>> = {
  burning: 'Burning',
  chill: 'Chilled',
  frozen: 'Frozen',
  shocked: 'Shocked',
  staggered: 'Staggered',
  wet: 'Wet',
  rooted: 'Rooted',
  rot: 'Rotting',
  exposed: 'Exposed',
  blinded: 'Blinded',
  lifted: 'Lifted',
  slowed: 'Slowed',
  mending: 'Mending',
  shrouded: 'Shrouded',
  hastened: 'Hastened',
};

const BANE_VERBS: Readonly<Partial<Record<StatusId, string>>> = {
  burning: 'begins Burning',
  chill: 'is Chilled',
  shocked: 'is Shocked',
  staggered: 'is Staggered',
  wet: 'is soaked',
  rooted: 'is Rooted',
  rot: 'gains a stack of Rot',
  exposed: 'is Exposed',
  blinded: 'is Blinded',
  lifted: 'is Lifted',
  slowed: 'is Slowed',
};

export const TERRAIN_NAMES: Readonly<Record<TerrainTag, string>> = {
  flames: 'flames',
  ice: 'ice',
  puddle: 'puddles',
  charged: 'charged ground',
  rubble: 'rubble',
  overgrowth: 'overgrowth',
  blight: 'blight',
  consecrated: 'consecrated ground',
  well: 'a gravity well',
  stasis: 'a stasis field',
  oil: 'oil',
  ink: 'ink',
  slag: 'slag',
  grate: 'a metal grate',
  curtain: 'a curtain',
  smoke: 'smoke',
  steam: 'steam',
  miasma: 'miasma',
  darkness: 'darkness',
  gust: 'a gust lane',
};

const MISSILE: Readonly<Partial<Record<SourceId, string>>> = {
  fire: 'a mote of flame',
  frost: 'a shard of frost',
  lightning: 'a bolt of lightning',
  stone: 'a slug of stone',
  wind: 'a dart of wind',
  water: 'a spout of water',
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

const capitalize = (s: string): string => (s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1));

/** "takes 7 fire damage and begins Burning" — what happens to one affected unit. */
function consequence(clause: Clause, stats: ClauseStats): string {
  const source = clause.source ? SOURCES[clause.source] : null;
  const parts: string[] = [];

  if (clause.source === 'life') {
    return `is Rooted (an ally is healed ${stats.potency} instead)`;
  } else if (stats.potency > 0 && source) {
    parts.push(`takes ${stats.potency} ${source.noun === 'flame' ? 'fire' : source.noun} damage`);
  }

  const bane = source?.bane ? BANE_VERBS[source.bane] : null;
  if (bane) parts.push(bane);
  if (stats.push > 0) parts.push(`is pushed ${plural(stats.push, 'tile')}`);
  if (parts.length === 0) return 'is untouched';
  if (parts.length === 1) return parts[0]!;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function noun(clause: Clause): string {
  return clause.source ? SOURCES[clause.source].noun : '…';
}

type Where = { readonly primary: true } | { readonly primary: false; readonly trigger: TriggerId | null };

const reactive = (where: Where): boolean =>
  !where.primary && (where.trigger === 'on_taking_damage' || where.trigger === 'on_death');

/** Where a self-origin Form in a linked clause points. */
function heading(where: Where): string {
  if (where.primary) return '';
  if (where.trigger === 'on_taking_damage') return ' at the attacker';
  if (where.trigger === 'on_death') return ' at the killer';
  return ' onward from there';
}

function place(where: Where, reach: number): string {
  if (where.primary) return `up to ${plural(reach, 'tile')} away`;
  switch (where.trigger) {
    case 'on_death':
      return 'where the unit fell';
    case 'after_delay':
      return 'at the same spot';
    case 'on_cast':
      return 'around you';
    default:
      return 'at the point of impact';
  }
}

function formSentence(clause: Clause, stats: ClauseStats, where: Where): string {
  const src = noun(clause);
  const effect = consequence(clause, stats);

  switch (clause.form) {
    case 'projectile': {
      const missile = (clause.source && MISSILE[clause.source]) ?? `a bolt of ${src}`;
      const aim = where.primary ? `at a tile up to ${plural(stats.reach, 'tile')} away` : heading(where).trim();
      return `hurl ${missile} ${aim}. The first unit struck ${effect}.`;
    }
    case 'beam':
      return `fire a ${stats.length}-tile beam of ${src}${heading(where)} through every unit in a line: each ${effect}.`;
    case 'cone':
      return `breathe a ${stats.length}-tile cone of ${src}${heading(where)}: every unit in it ${effect}.`;
    case 'wave': {
      const width = stats.radius * 2 + 1;
      return `send a ${width}-wide wave of ${src} ${plural(stats.length, 'tile')}${reactive(where) ? heading(where) : ' ahead'}: everything it reaches ${effect}.`;
    }
    case 'wall': {
      const length = stats.radius * 2 + 1;
      const solid = clause.source === 'stone' || clause.source === 'frost' || clause.source === 'life';
      const body = `raise a ${length}-tile wall of ${src} ${place(where, stats.reach)} for ${plural(stats.duration, 'round')}.`;
      if (!solid) return `${body} Anything crossing it ${effect}.`;
      const blocks =
        clause.source === 'stone' ? 'movement, sight and projectiles' : clause.source === 'frost' ? 'movement and projectiles' : 'movement';
      return `${body} It blocks ${blocks}; units where it rises are shoved aside and ${effect === 'is untouched' ? 'unharmed' : `each ${effect}`}.`;
    }
    case 'zone': {
      const size = stats.radius * 2 + 1;
      return `seed a ${size}×${size} field of ${src} ${place(where, stats.reach)} for ${plural(stats.duration, 'round')}: everything inside ${effect} when it lands and again each round.`;
    }
    case 'trap':
      return `hide a ${src} snare ${place(where, stats.reach)}. The first unit to step on it ${effect}.`;
    case 'shield':
      return `ward yourself with ${src} for ${plural(stats.duration, 'round')}, absorbing ${stats.potency} damage.`;
    case 'enchantment':
      return `your next 3 strikes channel ${src}: each target ${effect}.`;
    case 'summon':
      return `call a ${src} construct (10 HP) ${place(where, stats.reach)} for ${plural(stats.duration, 'round')}. After each of your turns it strikes an adjacent enemy, which ${effect}.`;
    case null:
      return `shape ${clause.source ? src : 'something'} into a Form (choose one).`;
  }
}

function behaviorSentences(clause: Clause, stats: ClauseStats): string[] {
  const src = noun(clause);
  return clause.behaviors.map((behavior) => {
    switch (behavior) {
      case 'bounce':
        return 'It ricochets off obstacles up to twice.';
      case 'pierce':
        return 'It passes through up to 2 units.';
      case 'split':
        return `When it stops, it splinters into three shards (${Math.floor(stats.potency / 2)} damage each).`;
      case 'chain':
        return 'It leaps to up to 2 more units within 3 tiles, weakening with each link.';
      case 'home':
        return 'It seeks the nearest enemy.';
      case 'linger':
        return `It leaves ${src} lingering where it struck for 2 rounds.`;
      case 'orbit':
        return 'It circles its anchor for 2 rounds.';
      case 'expand':
        return 'It grows by 1 each round, up to +2.';
      case 'return':
        return 'Then it returns to you, striking again on the way.';
    }
  });
}

function inflectionSentences(clause: Clause): string[] {
  const out: string[] = [];
  if (clause.inflections.includes('selective')) out.push('It spares you and your allies.');
  if (clause.inflections.includes('imprint') && clause.source) {
    out.push(`It leaves ${TERRAIN_NAMES[SOURCES[clause.source].imprint]} on every tile it touches.`);
  }
  if (clause.inflections.includes('deliberate')) out.push('It resolves at the start of next round, and can be interrupted.');
  if (clause.inflections.includes('sustained')) out.push('It lasts while you concentrate (1 AP each turn, up to 4 rounds).');
  return out;
}

function clauseText(clause: Clause, where: Where, stats: ClauseStats): string {
  return [formSentence(clause, stats, where), ...behaviorSentences(clause, stats), ...inflectionSentences(clause)].join(' ');
}

export function conditionText(condition: Condition): string {
  switch (condition.kind) {
    case 'target_status':
      return `if the target was already ${STATUS_NAMES[condition.status]}${condition.consume ? ' (consuming it)' : ''}`;
    case 'target_terrain':
      return `if the target stands on ${TERRAIN_NAMES[condition.terrain]}${condition.consume ? ' (consuming it)' : ''}`;
    case 'anchor_terrain':
      return `if the tile has ${TERRAIN_NAMES[condition.terrain]}${condition.consume ? ' (consuming it)' : ''}`;
    case 'target_is':
      return {
        enemy: 'if the target is an enemy',
        ally: 'if the target is an ally',
        construct: 'if the target is a construct',
        anchored: 'if the target is Anchored',
        higher_ground: 'if the target stands on higher ground',
      }[condition.relation];
    case 'target_below_half':
      return 'if the target is below half health';
    case 'caster_overflowing':
      return 'if you are Overflowing';
  }
}

const DELAY_WORDS = ['', 'One round later', 'Two rounds later', 'Three rounds later'];

function leadIn(link: LinkedClause, parent: Clause): string {
  let lead: string;
  switch (link.trigger) {
    case 'on_impact':
      lead = 'On impact';
      break;
    case 'on_death':
      lead = parent.form === 'summon' ? 'When the construct is destroyed' : 'When a unit it damaged dies';
      break;
    case 'after_delay':
      lead = DELAY_WORDS[link.delay ?? 0] || 'Later';
      break;
    case 'on_cast':
      lead = 'As you cast';
      break;
    case 'on_movement':
      lead = 'Whenever an affected unit moves';
      break;
    case 'on_taking_damage':
      lead =
        parent.form === 'shield'
          ? 'The first time each round you take damage'
          : 'The first time each round an affected unit takes damage';
      break;
    case null:
      lead = 'When (choose a Trigger)';
      break;
  }
  return link.condition ? `${lead}, ${conditionText(link.condition)}` : lead;
}

export function describeIncantation(incantation: Incantation): Description {
  const clauses: DescribedClause[] = [];
  const primaryStats = clauseStats(incantation.primary);
  clauses.push({ path: [], text: capitalize(clauseText(incantation.primary, { primary: true }, primaryStats)) });

  const visit = (links: readonly LinkedClause[], prefix: number[], parent: Clause): void => {
    links.forEach((link, index) => {
      const path = [...prefix, index];
      const consumed = link.condition !== null && 'consume' in link.condition && link.condition.consume;
      const stats = clauseStats(link.clause, { consumed });
      const body = clauseText(link.clause, { primary: false, trigger: link.trigger }, stats);
      clauses.push({ path, text: `${leadIn(link, parent)}: ${body}` });
      visit(link.links, path, link.clause);
    });
  };
  visit(incantation.links, [], incantation.primary);

  return { clauses, text: clauses.map((c) => c.text).join(' ') };
}

// ------------------------------------------------------------------------ names

/**
 * `[Behavior epithet] [Source root] [Form noun] of [motif]`, from GAME_DESIGN.md §5.3.
 * The motif comes from the first Behavior found in the linked clauses, else the
 * first linked clause's Trigger.
 */
export function generateName(incantation: Incantation): string {
  const { primary } = incantation;
  if (!primary.form || !primary.source) return 'Unwritten Spell';

  const root = SOURCES[primary.source].root;
  const formNoun = FORM_NOUN_OVERRIDES[primary.source]?.[primary.form] ?? FORMS[primary.form].noun;
  const epithet = primary.behaviors[0] ? `${BEHAVIORS[primary.behaviors[0]].epithet} ` : '';

  let motif: string | null = null;
  const stack = [...incantation.links];
  while (stack.length > 0 && motif === null) {
    const link = stack.shift()!;
    const behavior = link.clause.behaviors[0];
    if (behavior) motif = BEHAVIORS[behavior].motif;
    stack.push(...link.links);
  }
  if (motif === null && incantation.links[0]?.trigger) motif = TRIGGERS[incantation.links[0].trigger].motif;

  return `${epithet}${root} ${formNoun}${motif ? ` of ${motif}` : ''}`;
}

export const spellName = (incantation: Incantation): string => incantation.name ?? generateName(incantation);
