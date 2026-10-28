import { err, ok, type Result } from '../core/result';
import { SCHEMA_VERSION, type ExpeditionState, type Profile } from './types';

/**
 * Saving (the M4 decision): runs and profiles are plain data, so a save is
 * their JSON plus the schema version. A save written by a different version,
 * or damaged, is refused with a reason — never half-read or quietly patched.
 * Where the text lives (localStorage) is the client's business.
 */

export type SaveProblem = 'corrupt' | 'outdated';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parse(text: string): Result<Record<string, unknown>, SaveProblem> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return err<SaveProblem>('corrupt');
  }
  if (!isObject(value)) return err<SaveProblem>('corrupt');
  if (value.schemaVersion !== SCHEMA_VERSION) return err<SaveProblem>(typeof value.schemaVersion === 'number' ? 'outdated' : 'corrupt');
  return ok(value);
}

export const serializeRun = (run: ExpeditionState): string => JSON.stringify(run);
export const serializeProfile = (profile: Profile): string => JSON.stringify(profile);

export function restoreRun(text: string): Result<ExpeditionState, SaveProblem> {
  const parsed = parse(text);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  const shaped =
    typeof v.seed === 'string' &&
    isObject(v.map) &&
    Array.isArray((v.map as Record<string, unknown>).nodes) &&
    isObject(v.stage) &&
    typeof (v.stage as Record<string, unknown>).kind === 'string' &&
    Array.isArray(v.grimoire) &&
    Array.isArray(v.satchel) &&
    typeof v.hp === 'number' &&
    typeof v.ink === 'number' &&
    isObject(v.recorded) &&
    typeof v.apprentice === 'boolean' &&
    typeof v.fights === 'number';
  return shaped ? ok(v as unknown as ExpeditionState) : err<SaveProblem>('corrupt');
}

export function restoreProfile(text: string): Result<Profile, SaveProblem> {
  const parsed = parse(text);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  const shaped = isObject(v.codex) && typeof v.insight === 'number' && Array.isArray(v.disciplines) && typeof v.runs === 'number' && Array.isArray(v.revealed) && typeof v.fullGrammar === 'boolean';
  return shaped ? ok(v as unknown as Profile) : err<SaveProblem>('corrupt');
}
