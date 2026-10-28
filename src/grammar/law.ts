import { SOURCES } from './catalog';
import { priceIncantation, type CostRow, type Price } from './price';
import { walkLinks, type Incantation, type SourceId } from './types';

/**
 * A Folio's Regional Law (GAME_DESIGN.md §4.3): it nudges what spells cost in
 * its fights and never forbids one. Each adjustment applies once per spell
 * that uses the Source anywhere in it, however many clauses do.
 */
export interface RegionalLaw {
  readonly name: string;
  /** Mana added to a spell that uses the Source; negative is cheaper. */
  readonly mana: Readonly<Partial<Record<SourceId, number>>>;
}

/** The Drowned Archive: water comes easily here, fire does not. Its metal shelves conduct lightning (board rules). */
export const CONDUCTIVE_STACKS: RegionalLaw = { name: 'Conductive Stacks', mana: { water: -1, fire: 1 } };

export function sourcesOf(incantation: Incantation): Set<SourceId> {
  const clauses = [incantation.primary, ...walkLinks(incantation).map((l) => l.link.clause)];
  return new Set(clauses.flatMap((c) => (c.source ? [c.source] : [])));
}

/** What a spell costs where `law` holds. Law adjustments are their own cost rows, after the glyphs. */
export function priceUnderLaw(incantation: Incantation, law: RegionalLaw | null): Price {
  const price = priceIncantation(incantation);
  if (!law) return price;
  const used = sourcesOf(incantation);
  const rows: CostRow[] = [...price.rows];
  let mana = price.mana;
  for (const [source, delta] of Object.entries(law.mana) as [SourceId, number][]) {
    if (delta === 0 || !used.has(source)) continue;
    rows.push({ path: [], family: 'adjustment', label: `${law.name}: ${SOURCES[source].name}`, mana: delta, instability: 0 });
    mana += delta;
  }
  if (mana < 1) {
    rows.push({ path: [], family: 'adjustment', label: 'Minimum 1 mana', mana: 1 - mana, instability: 0 });
    mana = 1;
  }
  return { ...price, mana, rows };
}

/** How a law reads to the player. */
export function describeLaw(law: RegionalLaw): string {
  const parts = (Object.entries(law.mana) as [SourceId, number][])
    .filter(([, delta]) => delta !== 0)
    .map(([source, delta]) => `${SOURCES[source].name} spells cost ${Math.abs(delta)} ${delta < 0 ? 'less' : 'more'} mana`);
  return `${law.name}: ${parts.join('; ')}.`;
}
