'use client';

import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { analyze, previewDrop, type ClausePath, type Glyph, type Incantation } from '@engine/api';
import { useEffect, useMemo, useReducer, useState } from 'react';
import { Announcer, useAnnounce } from '../announcer';
import { TestingArena } from '../arena/TestingArena';
import { glyphInfo, signed, type Family } from '@/lib/glyphs';
import { initialWorkshop, workshopReducer } from '@/lib/workshop';
import { Folio } from './Folio';
import { GlyphChip } from './GlyphChip';
import { Grimoire } from './Grimoire';
import { IncantationEditor, clauseLabel } from './IncantationEditor';
import { Satchel } from './Satchel';
import styles from './scriptorium.module.css';

interface ScriptoriumProps {
  /** Take the grimoire as it stands into Encounter 1. */
  readonly onEnterBattle?: (grimoire: readonly Incantation[]) => void;
}

export function Scriptorium({ onEnterBattle }: ScriptoriumProps) {
  return (
    <Announcer>
      <Workshop onEnterBattle={onEnterBattle} />
    </Announcer>
  );
}

function Workshop({ onEnterBattle }: ScriptoriumProps) {
  const [state, dispatch] = useReducer(workshopReducer, undefined, initialWorkshop);
  const [family, setFamily] = useState<Family>('source');
  const [focus, setFocus] = useState<{ path: ClausePath; family: Family } | null>(null);
  const [fitsOnly, setFitsOnly] = useState(false);
  const [dragging, setDragging] = useState<Glyph | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const announce = useAnnounce();

  const spell = state.grimoire[state.active]!;
  const analysis = useMemo(() => analyze(spell), [spell]);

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
    dispatch({ type: 'place', path: target.path, glyph });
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
        <header className={styles.masthead}>
          <p className={styles.eyebrow}>The Scriptorium</p>
          <h1 className={styles.title}>Write a spell</h1>
          {onEnterBattle && (
            <button type="button" className={styles.enterBattle} onClick={() => onEnterBattle(state.grimoire)}>
              Take this grimoire into the Reading Room
            </button>
          )}
          {state.armed && (
            <p className={styles.armedBanner} role="note">
              Holding <strong>{glyphInfo(state.armed).name}</strong> — choose a highlighted slot, or press Escape.
            </p>
          )}
        </header>

        <Grimoire grimoire={state.grimoire} active={state.active} canUndo={state.past.length > 0} canRedo={state.future.length > 0} dispatch={dispatch} />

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
          />
          <IncantationEditor
            spell={spell}
            armed={state.armed}
            dragging={dragging}
            dispatch={dispatch}
            onFocusSlot={focusSlot}
            highlight={highlight}
            onHighlight={setHighlight}
          />
          <Folio spell={spell} analysis={analysis} highlight={highlight} onRename={(name) => dispatch({ type: 'rename', name })} />
        </div>

        <TestingArena spell={spell} castable={analysis.validation.castable} spellName={analysis.name} />
      </div>

      <DragOverlay dropAnimation={null}>{dragging ? <GlyphChip glyph={dragging} dragFrom="overlay" /> : null}</DragOverlay>
    </DndContext>
  );
}
