/**
 * The expedition as the client sees it: a session in, a session out
 * (see `src/expedition/session.ts`), plus the read-only helpers screens need.
 */

export {
  abandonExpedition,
  chooseDiscovery,
  discoveryEvent,
  dismantleGlyph,
  encounterAction,
  enterNode,
  leaveScriptorium,
  newSession,
  restAtScriptorium,
  reviseSpell,
  setFullGrammar,
  rewriteGrimoire,
  skipMarginNote,
  startExpedition,
  takeLoot,
  buyWare,
  leaveMerchant,
  chooseCache,
  scoutNode,
  styleBounty,
  unlockDiscipline,
  type RunRejection,
  type RunStep,
} from '../expedition/session';
export { choices, allPaths, nodeById } from '../expedition/map';
export { DISCIPLINES, DISCOVERIES, MARGINAL_NOTES, MERCHANT, SCRIPTORIUM_REST, STYLE, type Discipline, type DiscoveryEvent } from '../expedition/content';
export { DISMANTLE_INK, SATCHEL_LIMIT, glyphKey, glyphsOf, ownedGlyphs, subtract, checkMarginNote, checkRewrite } from '../expedition/inventory';
export { INSIGHT, newProfile } from '../expedition/codex';
export { FEATURES, FEATURE_TEXT, TUTORIAL_KIT, visibleFeatures, type Feature } from '../expedition/apprentice';
export { hintsFor, type Hint, type HintId } from '../encounter/hints';
export { serializeRun, serializeProfile, restoreRun, restoreProfile, type SaveProblem } from '../expedition/save';
export type { EncounterAction } from './encounter';
export type {
  CodexRecord,
  DisciplineId,
  ExpeditionState,
  FolioMap,
  MapNode,
  NodeKind,
  PostMortem,
  Profile,
  Session,
  Stage,
  Bounty,
  Ware,
} from '../expedition/types';
