import {
  BEHAVIORS,
  FORMS,
  INFLECTIONS,
  SOURCES,
  TRIGGERS,
  type BehaviorId,
  type FormId,
  type Glyph,
  type InflectionId,
  type SourceId,
  type TriggerId,
} from '@engine/api';

export type Family = Glyph['family'];

export const FAMILY_LABELS: Readonly<Record<Family, string>> = {
  source: 'Sources',
  form: 'Forms',
  behavior: 'Behaviors',
  trigger: 'Triggers',
  inflection: 'Inflections',
};

export const FAMILY_ORDER: readonly Family[] = ['source', 'form', 'behavior', 'trigger', 'inflection'];

export interface GlyphInfo {
  readonly glyph: Glyph;
  readonly name: string;
  readonly mana: number;
  readonly instability: number;
  readonly summary: string;
  readonly simulated: boolean;
}

export function glyphInfo(glyph: Glyph): GlyphInfo {
  switch (glyph.family) {
    case 'source': {
      const d = SOURCES[glyph.id];
      return { glyph, name: d.name, mana: d.mana, instability: d.instability, summary: d.law, simulated: d.simulated };
    }
    case 'form': {
      const d = FORMS[glyph.id];
      const summary = `${d.ap} AP · potency ${d.potency} · reach ${d.reach}${d.duration ? ` · lasts ${d.duration}` : ''}`;
      return { glyph, name: d.name, mana: d.mana, instability: d.instability, summary, simulated: d.simulated };
    }
    case 'behavior': {
      const d = BEHAVIORS[glyph.id];
      return { glyph, name: d.name, mana: d.mana, instability: d.instability, summary: d.summary, simulated: d.simulated };
    }
    case 'trigger': {
      const d = TRIGGERS[glyph.id];
      return { glyph, name: d.name, mana: d.mana, instability: d.instability, summary: d.summary, simulated: d.simulated };
    }
    case 'inflection': {
      const d = INFLECTIONS[glyph.id];
      return { glyph, name: d.name, mana: d.mana, instability: d.instability, summary: d.summary, simulated: d.simulated };
    }
  }
}

export function allGlyphs(family: Family): Glyph[] {
  switch (family) {
    case 'source':
      return (Object.keys(SOURCES) as SourceId[]).map((id) => ({ family, id }));
    case 'form':
      return (Object.keys(FORMS) as FormId[]).map((id) => ({ family, id }));
    case 'behavior':
      return (Object.keys(BEHAVIORS) as BehaviorId[]).map((id) => ({ family, id }));
    case 'trigger':
      return (Object.keys(TRIGGERS) as TriggerId[]).map((id) => ({ family, id }));
    case 'inflection':
      return (Object.keys(INFLECTIONS) as InflectionId[]).map((id) => ({ family, id }));
  }
}

export const glyphKey = (g: Glyph): string => `${g.family}:${g.id}`;

export function parseGlyphKey(key: string): Glyph {
  const [family, id] = key.split(':') as [Family, string];
  return { family, id } as Glyph;
}

/** Colour token for a Source; other families use the ink accent. */
export const sourceColor = (id: SourceId): string => `var(--src-${id})`;

/** Signed cost like "+2" / "−2" / "0", with a real minus sign. */
export function signed(n: number): string {
  if (n > 0) return `+${n}`;
  if (n < 0) return `−${Math.abs(n)}`;
  return '0';
}
