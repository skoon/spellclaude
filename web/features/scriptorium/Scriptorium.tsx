'use client';

import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import {
  FEATURES,
  TEMPLATES,
  analyze,
  glyphKey,
  glyphsOf,
  previewDrop,
  subtract,
  walkLinks,
  type ClausePath,
  type Feature,
  type Glyph,
  type Incantation,
  type SpellTemplate,
} from '@engine/api';
import { useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import { Announcer, useAnnounce } from '../announcer';
import { TestingArena } from '../arena/TestingArena';
import { glyphInfo, signed, type Family } from '@/lib/glyphs';
import { initialWorkshop, workshopFrom, workshopReducer, type Edit } from '@/lib/workshop';
import { Folio } from './Folio';
import { GlyphChip } from './GlyphChip';
import { Grimoire } from './Grimoire';
import { IncantationEditor, clauseLabel } from './IncantationEditor';
import { Satchel } from './Satchel';
import { PageHeader } from '../shell/PageHeader';
import styles from './scriptorium.module.css';

/**
 * Editing inside an expedition: only glyphs you own can be written, and what
 * "keeping" the grimoire means is the run's rule — a full rewrite at a
 * Scriptorium, or a single Margin Note after a fight.
 */
export interface ExpeditionEditing {
  readonly grimoire: readonly Incantation[];
  /** Every glyph owned: the Satchel plus everything already written into spells. */
  readonly owned: readonly Glyph[];
  readonly heading: string;
  readonly instructions: string;
  readonly commitLabel: string;
  /** Keep the grimoire; returns why it was refused, or `null` once it is kept. */
  readonly onCommit: (grimoire: readonly Incantation[]) => string | null;
  /** Other choices on this screen, e.g. rest, skip, leave. */
  readonly actions?: ReactNode;
}

interface ScriptoriumProps {
  /** Practice: take the grimoire as it stands into the Reading Room. */
  readonly onEnterBattle?: (grimoire: readonly Incantation[]) => void;
  readonly expedition?: ExpeditionEditing;
  /** What Apprentice mode has revealed; leave out to show the whole grammar. */
  readonly features?: readonly Feature[];
  /** The Show full grammar switch, when this editor offers it. */
  readonly grammar?: { readonly full: boolean; readonly onChange: (full: boolean) => void };
  /** Where the header's navigation leads, e.g. back to the title screen. */
  readonly navigation?: ReactNode;
}

/** The slots a template is written in, as Apprentice features. */
function templateNeeds(template: SpellTemplate): Feature[] {
  const families = new Set(glyphsOf(template.incantation).map((g) => g.family));
  const links = walkLinks(template.incantation);
  return [
    ...(families.has('behavior') ? (['behaviors'] as const) : []),
    ...(families.has('inflection') ? (['inflections'] as const) : []),
    ...(links.length > 0 ? (['links'] as const) : []),
    ...(links.some((l) => l.link.condition !== null) ? (['conditions'] as const) : []),
  ];
}

export function Scriptorium(props: ScriptoriumProps) {
  return (
    <Announcer>
      <Workshop {...props} />
    </Announcer>
  );
}

const tally = (glyphs: readonly Glyph[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const g of glyphs) counts.set(glyphKey(g), (counts.get(glyphKey(g)) ?? 0) + 1);
  return counts;
};

function Workshop({ onEnterBattle, expedition, features, grammar, navigation }: ScriptoriumProps) {
  const [state, dispatchRaw] = useReducer(workshopReducer, expedition?.grimoire, (grimoire) => (grimoire ? workshopFrom(grimoire) : initialWorkshop()));
  const [refusal, setRefusal] = useState<string | null>(null);
  const [family, setFamily] = useState<Family>('source');
  const [focus, setFocus] = useState<{ path: ClausePath; family: Family } | null>(null);
  const [fitsOnly, setFitsOnly] = useState(false);
  const [dragging, setDragging] = useState<Glyph | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const announce = useAnnounce();

  const spell = state.grimoire[state.active]!;
  const analysis = useMemo(() => analyze(spell), [spell]);

  const visible = useMemo(() => new Set(features ?? FEATURES), [features]);
  const families = useMemo(
    () => (['source', 'form', ...(visible.has('behaviors') ? ['behavior'] : []), ...(visible.has('links') ? ['trigger'] : []), ...(visible.has('inflections') ? ['inflection'] : [])] as Family[]),
    [visible],
  );
  const templates = useMemo(() => TEMPLATES.filter((t) => templateNeeds(t).every((f) => visible.has(f))), [visible]);

  const stock = useMemo(() => {
    if (!expedition) return undefined;
    const owned = tally(expedition.owned);
    const used = tally(state.grimoire.flatMap(glyphsOf));
    return { owned, left: new Map([...owned].map(([key, n]) => [key, n - (used.get(key) ?? 0)])) };
  }, [expedition, state.grimoire]);

  const dispatch: Edit = (action) => {
    if (expedition) {
      const missing = subtract(workshopReducer(state, action).grimoire.flatMap(glyphsOf), expedition.owned);
      if (missing.length > 0) {
        announce(`You have no ${glyphInfo(missing[0]!).name} left to write with; every one you own is already in a spell.`);
        dispatchRaw({ type: 'arm', glyph: null });
        return false;
      }
    }
    dispatchRaw(action);
    return true;
  };

  const commit = () => {
    if (!expedition) return;
    const problem = expedition.onCommit(state.grimoire);
    setRefusal(problem);
    announce(problem ? `Not kept: ${problem}.` : 'Kept.');
  };

  // A small activation distance keeps a click on a chip a click, not a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        dispatch({ type: event.shiftKey ? 'redo' : 'undo' });
      } else if (event.key === 'Escape' && state.armed) {
        dispatch({ type: 'arm', glyph: null });
        announce('Put the glyph back.');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.armed, announce]);

  const focusSlot = (path: ClausePath, slotFamily: Family) => {
    setFocus({ path, family: slotFamily });
    if (!state.armed) setFamily(slotFamily);
  };

  const onDragStart = (event: DragStartEvent) => {
    const glyph = event.active.data.current?.glyph as Glyph | undefined;
    if (glyph) setDragging(glyph);
  };

  const onDragEnd = (event: DragEndEvent) => {
    const glyph = event.active.data.current?.glyph as Glyph | undefined;
    const target = event.over?.data.current as { path: ClausePath; family: Family } | undefined;
    setDragging(null);
    if (!glyph || !target) return;
    if (target.family !== glyph.family) {
      announce(`${glyphInfo(glyph).name} is a ${glyph.family}; that slot takes a ${target.family}.`);
      return;
    }
    const preview = previewDrop(spell, target.path, glyph);
    if (!preview.allowed) {
      announce(preview.reason ? `Can't place ${glyphInfo(glyph).name}: ${preview.reason}` : `${glyphInfo(glyph).name} is already there.`);
      return;
    }
    if (!dispatch({ type: 'place', path: target.path, glyph })) return;
    announce(`Placed ${glyphInfo(glyph).name} on the ${clauseLabel(target.path)}: ${signed(preview.diff.mana)} mana, ${signed(preview.diff.instability)} instability.`);
  };

  return (
    <DndContext
      // A stable id keeps dnd-kit's generated ARIA ids identical on server and client.
      id="scriptorium"
      sensors={sensors}
      accessibility={{
        screenReaderInstructions: {
          draggable: 'Press to pick up this glyph, then choose a slot to place it. With a pointer, you can also drag it onto a slot.',
        },
      }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <div className={styles.shell}>
        <PageHeader
          eyebrow="The Scriptorium"
          title={expedition?.heading ?? 'Write a spell'}
          titleId="scriptorium-title"
          actions={
            (grammar || onEnterBattle || navigation) && (
              <>
                {grammar && (
                  <label className={styles.grammarToggle}>
                    <input type="checkbox" id="full-grammar" checked={grammar.full} onChange={(e) => grammar.onChange(e.target.checked)} />
                    Show full grammar
                  </label>
                )}
                {onEnterBattle && (
                  <button type="button" className={styles.enterBattle} onClick={() => onEnterBattle(state.grimoire)}>
                    Take this grimoire into the Reading Room
                  </button>
                )}
                {navigation}
              </>
            )
          }
        />
        {state.armed && (
          <p className={styles.armedBanner} role="note">
            Holding <strong>{glyphInfo(state.armed).name}</strong> — choose a highlighted slot, or press Escape.
          </p>
        )}

        {expedition && (
          <div className={styles.commitBar} role="group" aria-label="Keep or leave">
            <p>
              {expedition.instructions}
              {refusal && <span className={styles.refusal}> Not kept: {refusal}.</span>}
            </p>
            <button type="button" data-primary onClick={commit}>
              {expedition.commitLabel}
            </button>
            {expedition.actions}
          </div>
        )}

        <Grimoire templates={templates} grimoire={state.grimoire} active={state.active} canUndo={state.past.length > 0} canRedo={state.future.length > 0} dispatch={dispatch} />

        <div className={styles.workbench}>
          <Satchel
            family={family}
            onFamily={setFamily}
            armed={state.armed}
            onArm={(glyph) => {
              dispatch({ type: 'arm', glyph });
              if (glyph) announce(`Holding ${glyphInfo(glyph).name}. Choose a ${glyph.family} slot to place it.`);
            }}
            focus={focus}
            spell={spell}
            fitsOnly={fitsOnly}
            onFitsOnly={setFitsOnly}
            stock={stock}
            families={families}
          />
          <IncantationEditor
            spell={spell}
            armed={state.armed}
            dragging={dragging}
            dispatch={dispatch}
            onFocusSlot={focusSlot}
            highlight={highlight}
            onHighlight={setHighlight}
            features={features ? visible : null}
          />
          <Folio spell={spell} analysis={analysis} highlight={highlight} detail={visible.has('inflections')} onRename={(name) => dispatch({ type: 'rename', name })} />
        </div>

        {visible.has('arena') && <TestingArena spell={spell} castable={analysis.validation.castable} spellName={analysis.name} />}
      </div>

      <DragOverlay dropAnimation={null}>{dragging ? <GlyphChip glyph={dragging} dragFrom="overlay" /> : null}</DragOverlay>
    </DndContext>
  );
}
