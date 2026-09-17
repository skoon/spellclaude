/**
 * The spell grammar: the vocabulary an incantation is written in.
 *
 * Pure data types, no behaviour. Everything that knows what a glyph *does*
 * reads from `catalog.ts`; everything that knows how a spell *resolves* lives
 * in `src/resolution/`.
 */

export type SourceId =
  | 'fire'
  | 'frost'
  | 'lightning'
  | 'stone'
  | 'wind'
  | 'water'
  | 'life'
  | 'decay'
  | 'light'
  | 'shadow'
  | 'gravity'
  | 'time';

export type FormId =
  | 'projectile'
  | 'beam'
  | 'cone'
  | 'wave'
  | 'wall'
  | 'zone'
  | 'trap'
  | 'shield'
  | 'enchantment'
  | 'summon';

export type BehaviorId = 'bounce' | 'pierce' | 'split' | 'chain' | 'orbit' | 'home' | 'linger' | 'expand' | 'return';

export type TriggerId = 'on_cast' | 'on_impact' | 'on_movement' | 'on_taking_damage' | 'on_death' | 'after_delay';

export type InflectionId =
  | 'far'
  | 'wide'
  | 'enduring'
  | 'potent'
  | 'forceful'
  | 'gentle'
  | 'selective'
  | 'imprint'
  | 'efficient'
  | 'swift'
  | 'deliberate'
  | 'sustained';

export type StatusId =
  | 'burning'
  | 'chill'
  | 'frozen'
  | 'shocked'
  | 'staggered'
  | 'wet'
  | 'rooted'
  | 'rot'
  | 'exposed'
  | 'blinded'
  | 'lifted'
  | 'slowed'
  | 'mending'
  | 'shrouded'
  | 'hastened';

export type GroundKind =
  | 'flames'
  | 'ice'
  | 'puddle'
  | 'charged'
  | 'rubble'
  | 'overgrowth'
  | 'blight'
  | 'consecrated'
  | 'well'
  | 'stasis'
  | 'oil'
  | 'ink'
  | 'slag'
  | 'grate'
  | 'curtain';

export type AirKind = 'smoke' | 'steam' | 'miasma' | 'darkness' | 'gust';

export type TerrainTag = GroundKind | AirKind;

export type GlyphFamily = 'source' | 'form' | 'behavior' | 'trigger' | 'inflection';

// ------------------------------------------------------------------ conditions

export type Relation = 'enemy' | 'ally' | 'construct' | 'anchored' | 'higher_ground';

export type Condition =
  | { readonly kind: 'target_status'; readonly status: StatusId; readonly consume: boolean }
  | { readonly kind: 'target_terrain'; readonly terrain: TerrainTag; readonly consume: boolean }
  | { readonly kind: 'anchor_terrain'; readonly terrain: TerrainTag; readonly consume: boolean }
  | { readonly kind: 'target_is'; readonly relation: Relation }
  | { readonly kind: 'target_below_half' }
  | { readonly kind: 'caster_overflowing' };

// -------------------------------------------------------------------- clauses

/**
 * One clause of a spell. Slots are nullable because the editor works on
 * half-written spells: a template is exactly a clause with empty slots.
 */
export interface Clause {
  readonly form: FormId | null;
  readonly source: SourceId | null;
  readonly behaviors: readonly BehaviorId[];
  readonly inflections: readonly InflectionId[];
}

export interface LinkedClause {
  readonly trigger: TriggerId | null;
  /** Rounds, for `after_delay` only (1–3). */
  readonly delay: number | null;
  readonly condition: Condition | null;
  readonly clause: Clause;
  /** Nested links. The grammar allows depth 2; the resolver defends against more. */
  readonly links: readonly LinkedClause[];
}

export interface Incantation {
  /** A player-chosen name. When absent, the generated name is shown. */
  readonly name: string | null;
  readonly primary: Clause;
  readonly links: readonly LinkedClause[];
}

/**
 * Addresses a clause inside an incantation: `[]` is the primary, `[1]` the
 * second linked clause, `[1, 0]` that clause's first nested link.
 */
export type ClausePath = readonly number[];

export const pathKey = (path: ClausePath): string => (path.length === 0 ? 'primary' : path.join('.'));

export const emptyClause = (): Clause => ({ form: null, source: null, behaviors: [], inflections: [] });

export function clauseAt(incantation: Incantation, path: ClausePath): Clause | null {
  return linkAt(incantation, path)?.clause ?? (path.length === 0 ? incantation.primary : null);
}

export function linkAt(incantation: Incantation, path: ClausePath): LinkedClause | null {
  if (path.length === 0) return null;
  let links = incantation.links;
  let found: LinkedClause | null = null;
  for (const index of path) {
    found = links[index] ?? null;
    if (!found) return null;
    links = found.links;
  }
  return found;
}

/** Every linked clause with its path and depth, in written (resolution) order. */
export function walkLinks(incantation: Incantation): { link: LinkedClause; path: number[]; depth: number }[] {
  const out: { link: LinkedClause; path: number[]; depth: number }[] = [];
  const visit = (links: readonly LinkedClause[], prefix: number[]): void => {
    links.forEach((link, index) => {
      const path = [...prefix, index];
      out.push({ link, path, depth: path.length });
      visit(link.links, path);
    });
  };
  visit(incantation.links, []);
  return out;
}
