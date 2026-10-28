import {
  BRINE_SURGE,
  EMBER_BOLT,
  FLINT_RAMPART,
  RIME_SHARD_OF_SPLINTERS,
  addLink,
  moveLink,
  placeGlyph,
  removeGlyph,
  removeLink,
  rename,
  setCondition,
  setDelay,
  type ClausePath,
  type Condition,
  type Glyph,
  type Incantation,
} from '@engine/api';

/**
 * Scriptorium state: the grimoire being edited, which spell is open, the glyph
 * armed for keyboard placement, and undo/redo history. Every edit goes through
 * the engine's pure editor functions, so history is just a list of snapshots.
 */

export const GRIMOIRE_SLOTS = 4;

export interface WorkshopState {
  readonly grimoire: readonly Incantation[];
  readonly active: number;
  /** A glyph picked up from the satchel, waiting for a slot. The keyboard path. */
  readonly armed: Glyph | null;
  readonly past: readonly (readonly Incantation[])[];
  readonly future: readonly (readonly Incantation[])[];
}

export type WorkshopAction =
  | { type: 'place'; path: ClausePath; glyph: Glyph }
  | { type: 'remove'; path: ClausePath; glyph: Glyph }
  | { type: 'add_link'; parent: ClausePath }
  | { type: 'remove_link'; path: ClausePath }
  | { type: 'move_link'; path: ClausePath; to: number }
  | { type: 'set_condition'; path: ClausePath; condition: Condition | null }
  | { type: 'set_delay'; path: ClausePath; delay: number }
  | { type: 'rename'; name: string }
  | { type: 'replace'; incantation: Incantation }
  | { type: 'open'; index: number }
  | { type: 'arm'; glyph: Glyph | null }
  | { type: 'undo' }
  | { type: 'redo' };

/** Apply an edit; `false` when it was refused (an expedition refuses glyphs you do not own). */
export type Edit = (action: WorkshopAction) => boolean;

export const workshopFrom = (grimoire: readonly Incantation[]): WorkshopState => ({
  grimoire,
  active: 0,
  armed: null,
  past: [],
  future: [],
});

export const initialWorkshop = (): WorkshopState => workshopFrom([EMBER_BOLT, BRINE_SURGE, FLINT_RAMPART, RIME_SHARD_OF_SPLINTERS]);

const HISTORY_LIMIT = 100;

function edit(state: WorkshopState, f: (spell: Incantation) => Incantation): WorkshopState {
  const current = state.grimoire[state.active]!;
  const next = f(current);
  if (JSON.stringify(next) === JSON.stringify(current)) return state;
  const grimoire = state.grimoire.map((spell, i) => (i === state.active ? next : spell));
  return {
    ...state,
    grimoire,
    past: [...state.past, state.grimoire].slice(-HISTORY_LIMIT),
    future: [],
  };
}

export function workshopReducer(state: WorkshopState, action: WorkshopAction): WorkshopState {
  switch (action.type) {
    case 'place':
      return { ...edit(state, (s) => placeGlyph(s, action.path, action.glyph)), armed: null };
    case 'remove':
      return edit(state, (s) => removeGlyph(s, action.path, action.glyph));
    case 'add_link':
      return edit(state, (s) => addLink(s, action.parent));
    case 'remove_link':
      return edit(state, (s) => removeLink(s, action.path));
    case 'move_link':
      return edit(state, (s) => moveLink(s, action.path, action.to));
    case 'set_condition':
      return edit(state, (s) => setCondition(s, action.path, action.condition));
    case 'set_delay':
      return edit(state, (s) => setDelay(s, action.path, action.delay));
    case 'rename':
      return edit(state, (s) => rename(s, action.name));
    case 'replace':
      return edit(state, () => action.incantation);
    case 'open':
      return { ...state, active: Math.max(0, Math.min(state.grimoire.length - 1, action.index)), armed: null };
    case 'arm':
      return { ...state, armed: action.glyph };
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return { ...state, grimoire: previous, past: state.past.slice(0, -1), future: [state.grimoire, ...state.future] };
    }
    case 'redo': {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return { ...state, grimoire: next, past: [...state.past, state.grimoire], future: rest };
    }
  }
}
