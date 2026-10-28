import { DISCIPLINES, TUTORIAL_KIT, glyphsOf, type Incantation } from '@engine/api';

/**
 * Playtest telemetry for the five §9.1 success measures (GAME_DESIGN.md §9.1).
 * Stored only in this browser, never sent anywhere; the Codex summarises it
 * and exports it as JSON for whoever runs the playtest.
 */

export const TELEMETRY_KEY = 'palimpsest.telemetry';
export const TELEMETRY_VERSION = 1;

export type TelemetryRecord =
  /** At the start of each fight: is anything in the grimoire the player's own writing? */
  | { readonly kind: 'authored'; readonly at: string; readonly run: string; readonly fight: number; readonly authored: boolean }
  /** A successful cast, by the spell's written shape. */
  | { readonly kind: 'cast'; readonly at: string; readonly run: string; readonly spell: string; readonly name: string }
  /** "Did the spell do what you expected?" */
  | { readonly kind: 'expected'; readonly at: string; readonly run: string; readonly name: string; readonly yes: boolean }
  /** One player turn, from its start to Ending the turn. */
  | { readonly kind: 'turn'; readonly at: string; readonly run: string; readonly ms: number }
  | { readonly kind: 'win'; readonly at: string; readonly run: string }
  /** After a death: "Did you learn something you'll use next run?" */
  | { readonly kind: 'learned'; readonly at: string; readonly run: string; readonly yes: boolean };

export interface Telemetry {
  readonly version: number;
  readonly records: readonly TelemetryRecord[];
}

export const emptyTelemetry = (): Telemetry => ({ version: TELEMETRY_VERSION, records: [] });

/** A spell's shape, ignoring its name: two spells written the same are the same spell. */
export const spellKey = (spell: Incantation): string => JSON.stringify({ primary: spell.primary, links: spell.links });

const KIT_SPELLS = new Set([...Object.values(DISCIPLINES).flatMap((d) => d.spells), ...TUTORIAL_KIT.spells].map(spellKey));

/** Whether a grimoire holds a spell the player wrote: anything written that no starting kit contains. */
export const hasAuthored = (grimoire: readonly Incantation[]): boolean =>
  grimoire.some((spell) => glyphsOf(spell).length > 0 && !KIT_SPELLS.has(spellKey(spell)));

export interface Measure {
  readonly question: string;
  readonly target: string;
  /** The measured value in words, or `null` with no data yet. */
  readonly value: string | null;
  readonly met: boolean | null;
  readonly samples: number;
}

const share = (n: number, of: number): number => (of === 0 ? 0 : n / of);
const pct = (x: number): string => `${Math.round(x * 100)}%`;

export function summarise(telemetry: Telemetry): Measure[] {
  const r = telemetry.records;
  const of = <K extends TelemetryRecord['kind']>(kind: K) => r.filter((x): x is Extract<TelemetryRecord, { kind: K }> => x.kind === kind);

  // 1 · Do players author? Of runs that reached their third fight, how many had written a spell by then.
  const authoredRuns = new Map<string, boolean>();
  for (const a of of('authored')) {
    if (a.fight > 3) continue;
    authoredRuns.set(a.run, (authoredRuns.get(a.run) ?? false) || a.authored);
  }
  const reachedThird = [...authoredRuns.keys()].filter((run) => of('authored').some((a) => a.run === run && a.fight === 3));
  const authoredShare = share(reachedThird.filter((run) => authoredRuns.get(run)).length, reachedThird.length);

  // 2 · Is there more than one answer? The most common spell's share of winning runs.
  const wins = [...new Set(of('win').map((w) => w.run))];
  const used = new Map<string, { name: string; wins: number }>();
  for (const run of wins) {
    for (const [spell, name] of new Map(of('cast').filter((c) => c.run === run).map((c) => [c.spell, c.name]))) {
      used.set(spell, { name, wins: (used.get(spell)?.wins ?? 0) + 1 });
    }
  }
  const top = [...used.values()].sort((a, b) => b.wins - a.wins)[0];
  const topShare = top ? share(top.wins, wins.length) : 0;

  // 3 · Is it predictable?
  const expected = of('expected');
  const expectedShare = share(expected.filter((e) => e.yes).length, expected.length);

  // 4 · Are turns brisk? Median player turn.
  const turns = of('turn')
    .map((t) => t.ms)
    .sort((a, b) => a - b);
  const median = turns.length === 0 ? 0 : turns.length % 2 ? turns[(turns.length - 1) / 2]! : (turns[turns.length / 2 - 1]! + turns[turns.length / 2]!) / 2;

  // 5 · Is failure useful?
  const learned = of('learned');
  const learnedShare = share(learned.filter((l) => l.yes).length, learned.length);

  return [
    {
      question: 'Do players author?',
      target: '≥ 70% of runs have written their own spell by the third fight',
      value: reachedThird.length ? pct(authoredShare) : null,
      met: reachedThird.length ? authoredShare >= 0.7 : null,
      samples: reachedThird.length,
    },
    {
      question: 'Is there more than one answer?',
      target: 'no single spell in more than 40% of wins',
      value: top ? `${top.name} in ${pct(topShare)} of wins` : null,
      met: top ? topShare <= 0.4 : null,
      samples: wins.length,
    },
    {
      question: 'Is it predictable?',
      target: '≥ 80% say the spell did what they expected',
      value: expected.length ? pct(expectedShare) : null,
      met: expected.length ? expectedShare >= 0.8 : null,
      samples: expected.length,
    },
    {
      question: 'Are turns brisk?',
      target: 'median player turn under 45 s',
      value: turns.length ? `${Math.round(median / 1000)} s` : null,
      met: turns.length ? median < 45_000 : null,
      samples: turns.length,
    },
    {
      question: 'Is failure useful?',
      target: '≥ 70% learned something they will use next run',
      value: learned.length ? pct(learnedShare) : null,
      met: learned.length ? learnedShare >= 0.7 : null,
      samples: learned.length,
    },
  ];
}

/** Read telemetry; `problem` says why stored data was unusable (it is then left in place, not used). */
export function loadTelemetry(storage: Storage): { telemetry: Telemetry; problem: string | null } {
  const text = storage.getItem(TELEMETRY_KEY);
  if (text === null) return { telemetry: emptyTelemetry(), problem: null };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { telemetry: emptyTelemetry(), problem: 'Stored playtest data is damaged and could not be read.' };
  }
  const v = value as Partial<Telemetry>;
  if (v?.version !== TELEMETRY_VERSION || !Array.isArray(v.records)) {
    return { telemetry: emptyTelemetry(), problem: 'Stored playtest data is from a different version and was not read.' };
  }
  return { telemetry: v as Telemetry, problem: null };
}

export function saveTelemetry(storage: Storage, telemetry: Telemetry): string | null {
  try {
    storage.setItem(TELEMETRY_KEY, JSON.stringify(telemetry));
    return null;
  } catch (error) {
    return `Playtest data could not be saved: ${error instanceof Error ? error.message : String(error)}`;
  }
}
