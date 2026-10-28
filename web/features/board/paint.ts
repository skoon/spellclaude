import { groundToken } from './motifs';

/**
 * The board's colours, read from the design tokens on the page so the canvas
 * follows light and dark themes exactly as the rest of the UI does.
 */

export interface Paint {
  readonly ground: string;
  readonly surface: string;
  readonly surfaceSunk: string;
  readonly ink: string;
  readonly inkSoft: string;
  readonly inkFaint: string;
  readonly rule: string;
  readonly ruleStrong: string;
  readonly lapis: string;
  readonly rubric: string;
  readonly amber: string;
  readonly ok: string;
  readonly source: (id: string) => string;
  /** Any design token by name, e.g. `--src-water`. */
  readonly token: (name: string) => string;
}

export function readPaint(element: Element): Paint {
  const style = getComputedStyle(element);
  const token = (name: string): string => style.getPropertyValue(name).trim();
  return {
    ground: token('--ground'),
    surface: token('--surface'),
    surfaceSunk: token('--surface-sunk'),
    ink: token('--ink'),
    inkSoft: token('--ink-soft'),
    inkFaint: token('--ink-faint'),
    rule: token('--rule'),
    ruleStrong: token('--rule-strong'),
    lapis: token('--lapis'),
    rubric: token('--rubric'),
    amber: token('--amber'),
    ok: token('--ok'),
    source: (id: string) => token(`--src-${id}`),
    token,
  };
}

/** The colour a ground terrain is tinted with (see `motifs.ts`). */
export const groundColour = (paint: Paint, kind: string): string => paint.token(groundToken(kind));
