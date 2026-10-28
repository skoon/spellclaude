import { BEHAVIORS, FORMS, SOURCES, type BehaviorId, type FormId, type Incantation, type LinkedClause } from '@engine/api';
import { sourcePattern } from '../board/motifs';
import { Pattern, usePatternPrefix } from '../board/patterns';
import styles from './sigil.module.css';

/**
 * A spell's sigil (GAME_DESIGN.md §5.3): an outer ring shaped by its Form, an
 * inner fill patterned by its Source, a notch per Behavior and a satellite rune
 * per linked clause. Every mark sits in a fixed place for what it stands for,
 * so two sigils that look alike really are the same spell.
 */

/** Drawn in a 48-unit box, inset 4. */
export const FORM_SHAPES: Readonly<Record<FormId, string>> = {
  projectile: 'M24 4 L44 24 L24 44 L4 24 Z',
  beam: 'M4 18 H44 V30 H4 Z',
  cone: 'M24 4 L44 44 H4 Z',
  wave: 'M4 30 Q14 10 24 30 T44 30 V44 H4 Z',
  wall: 'M10 4 H38 V44 H10 Z',
  zone: 'M24 4 A20 20 0 1 1 23.99 4 Z',
  trap: 'M4 4 H44 V44 H4 Z',
  shield: 'M24 4 L44 12 V26 Q44 40 24 44 Q4 40 4 26 V12 Z',
  enchantment: 'M22 4 H26 V32 H34 V36 H26 V44 H22 V36 H14 V32 H22 Z',
  summon: 'M24 4 L30 18 L44 18 L33 28 L37 44 L24 35 L11 44 L15 28 L4 18 L18 18 Z',
};

// One slot per Behavior across the top, in catalogue order, whatever order the spell lists them in.
const BEHAVIOR_SLOTS = Object.keys(BEHAVIORS) as BehaviorId[];
export const notchX = (behavior: BehaviorId): number => 12 + BEHAVIOR_SLOTS.indexOf(behavior) * 5;

// A legal spell has at most three linked clauses (LIMITS.linkedClauses); the fourth slot shows an over-full draft.
const SATELLITE_X = [14, 26, 38, 50] as const;

/** Every linked clause, nested ones after their parent. */
export function linkedClauses(links: readonly LinkedClause[]): LinkedClause[] {
  return links.flatMap((link) => [link, ...linkedClauses(link.links)]);
}

const list = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** What the sigil shows, in words, for when it stands alone. */
export function sigilLabel(spell: Incantation): string {
  const { form, source, behaviors } = spell.primary;
  const parts = [`${form ? FORMS[form].name : 'No Form'} of ${source ? SOURCES[source].name : 'no Source'}`];
  if (behaviors.length > 0) parts.push(`notched for ${list(behaviors.map((b) => BEHAVIORS[b].name))}`);
  const links = linkedClauses(spell.links).length;
  if (links > 0) parts.push(`with ${links} linked ${links === 1 ? 'clause' : 'clauses'}`);
  return `Sigil: ${parts.join(', ')}.`;
}

interface SigilProps {
  readonly spell: Incantation;
  /** CSS pixels. */
  readonly size?: number;
  /** Name the sigil for assistive tech. Off where the spell's name and description sit beside it. */
  readonly labelled?: boolean;
}

export function Sigil({ spell, size = 48, labelled = false }: SigilProps) {
  const prefix = usePatternPrefix();
  const { form, source, behaviors } = spell.primary;
  const shape = FORM_SHAPES[form ?? 'zone'];
  const pattern = source ? sourcePattern(source) : null;
  const satellites = linkedClauses(spell.links).slice(0, SATELLITE_X.length);
  const naming = labelled ? { role: 'img', 'aria-label': sigilLabel(spell) } : { 'aria-hidden': true };

  return (
    <svg className={styles.sigil} width={size} height={size} viewBox="0 0 64 64" {...naming}>
      {pattern && (
        <defs>
          <Pattern prefix={prefix} id={pattern} />
        </defs>
      )}
      <g transform="translate(8 8)">
        <path d={shape} fill={source ? `var(--src-${source})` : 'var(--surface-sunk)'} fillOpacity={0.5} />
        {pattern && <path d={shape} fill={`url(#${prefix}-${pattern})`} data-part="source" data-pattern={pattern} />}
        <path d={shape} fill="none" stroke="var(--ink)" strokeWidth={3} strokeLinejoin="round" strokeDasharray={form ? undefined : '4 3'} data-part="ring" />
      </g>
      {[...new Set(behaviors)].map((b) => (
        <rect key={b} x={notchX(b) - 1.25} y={1} width={2.5} height={6} fill="var(--ink)" data-part="notch" data-behavior={b} />
      ))}
      {satellites.map((link, i) => (
        <circle
          key={i}
          cx={SATELLITE_X[i]}
          cy={58}
          r={4.5}
          fill={link.clause.source ? `var(--src-${link.clause.source})` : 'var(--surface-sunk)'}
          stroke="var(--ink)"
          strokeWidth={1.5}
          data-part="satellite"
        />
      ))}
    </svg>
  );
}
