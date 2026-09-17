import type { SpellId } from '../core/ids';
import { compileSpell, type CompiledSpell } from '../spells/compiler';
import type { SpellDefinition } from '../spells/nodes';
import type { SpellBook } from '../sim/context';
import { spellRegistries } from './registries';
import { DEMO_SPELLS } from './spells.demo';

/**
 * Compile a set of definitions into a runtime spell book.
 *
 * Throws on a compile failure rather than skipping the spell. A content bug
 * that silently drops a spell is far worse than a loud one at startup — the
 * game would just quietly not have it.
 */
export function buildSpellBook(definitions: readonly SpellDefinition[]): SpellBook {
  const book = new Map<SpellId, CompiledSpell>();
  for (const definition of definitions) {
    const compiled = compileSpell(definition, spellRegistries);
    if (!compiled.ok) {
      const detail = compiled.error.map((e) => `${e.code}: ${e.message}`).join('; ');
      throw new Error(`Failed to compile '${definition.name}' — ${detail}`);
    }
    book.set(definition.id, compiled.value);
  }
  return book;
}

export const demoSpellBook = (): SpellBook => buildSpellBook(DEMO_SPELLS);
