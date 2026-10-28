import { newSession, restoreProfile, restoreRun, serializeProfile, serializeRun, type SaveProblem, type Session } from '@engine/api';

/**
 * Where saves live: the browser's localStorage, one key for the profile and
 * one for the run in progress. The engine decides whether a save is readable;
 * this module only moves text and reports what went wrong. An unreadable save
 * is left in place until the player chooses to discard it.
 */

export const PROFILE_KEY = 'palimpsest.profile';
export const RUN_KEY = 'palimpsest.run';

export interface Loaded {
  readonly session: Session;
  /** Keys that held something unreadable, with the reason, for the title screen to report. */
  readonly problems: readonly { readonly key: string; readonly text: string }[];
}

const DESCRIBE: Readonly<Record<SaveProblem, string>> = {
  corrupt: 'is damaged and could not be read',
  outdated: 'was written by a different version of the game',
};

export function loadSession(storage: Storage): Loaded {
  const session = newSession();
  const problems: { key: string; text: string }[] = [];

  const profileText = storage.getItem(PROFILE_KEY);
  if (profileText !== null) {
    const profile = restoreProfile(profileText);
    if (profile.ok) session.profile = profile.value;
    else problems.push({ key: PROFILE_KEY, text: `Your Codex ${DESCRIBE[profile.error]}.` });
  }
  const runText = storage.getItem(RUN_KEY);
  if (runText !== null) {
    const run = restoreRun(runText);
    if (run.ok) session.run = run.value;
    else problems.push({ key: RUN_KEY, text: `Your saved expedition ${DESCRIBE[run.error]}.` });
  }
  return { session, problems };
}

/**
 * Write the session, leaving any key in `untouchable` alone (an unreadable save
 * the player has not yet chosen to discard). Returns what went wrong, or
 * `null` — a full or blocked storage must not fail silently.
 */
export function saveSession(storage: Storage, session: Session, untouchable: ReadonlySet<string> = new Set()): string | null {
  try {
    if (!untouchable.has(PROFILE_KEY)) storage.setItem(PROFILE_KEY, serializeProfile(session.profile));
    if (!untouchable.has(RUN_KEY)) {
      if (session.run) storage.setItem(RUN_KEY, serializeRun(session.run));
      else storage.removeItem(RUN_KEY);
    }
    return null;
  } catch (error) {
    return `Progress could not be saved: ${error instanceof Error ? error.message : String(error)}`;
  }
}

export function discardSave(storage: Storage, key: string): void {
  storage.removeItem(key);
}
