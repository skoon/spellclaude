'use client';

import { useDroppable } from '@dnd-kit/core';
import {
  LIMITS,
  STATUS_NAMES,
  TERRAIN_NAMES,
  previewDrop,
  type Clause,
  type ClausePath,
  type Condition,
  type Glyph,
  type Incantation,
  type LinkedClause,
  type StatusId,
  type TerrainTag,
} from '@engine/api';
import type { Dispatch } from 'react';
import { useAnnounce } from '../announcer';
import { glyphInfo, signed, type Family } from '@/lib/glyphs';
import type { Edit, WorkshopAction } from '@/lib/workshop';
import type { Feature } from '@engine/api';
import { GlyphChip } from './GlyphChip';
import styles from './scriptorium.module.css';

export const clauseLabel = (path: ClausePath): string => (path.length === 0 ? 'primary clause' : `linked clause ${path.map((i) => i + 1).join('.')}`);

export const slotId = (path: ClausePath, family: Family): string => `slot|${path.join('.')}|${family}`;

interface EditorProps {
  readonly spell: Incantation;
  readonly armed: Glyph | null;
  readonly dragging: Glyph | null;
  readonly dispatch: Edit;
  readonly onFocusSlot: (path: ClausePath, family: Family) => void;
  readonly highlight: string | null;
  readonly onHighlight: (key: string | null) => void;
  /** What Apprentice mode has revealed; `null` shows everything. A slot already holding a glyph always shows. */
  readonly features: ReadonlySet<Feature> | null;
}

const shows = (props: EditorProps, feature: Feature): boolean => props.features === null || props.features.has(feature);

export function IncantationEditor(props: EditorProps) {
  const { spell, dispatch } = props;
  const totalLinks = countLinks(spell.links);
  const announce = useAnnounce();

  return (
    <section className={styles.incantation} aria-labelledby="incantation-title">
      <h2 id="incantation-title" className={styles.panelTitle}>
        Incantation
      </h2>
      <ol className={styles.clauseList}>
        <ClauseRow {...props} path={[]} clause={spell.primary} link={null} totalLinks={totalLinks} />
      </ol>
      {shows(props, 'links') && (
        <button
          type="button"
          className={styles.addLink}
          disabled={totalLinks >= LIMITS.linkedClauses}
          onClick={() => {
            dispatch({ type: 'add_link', parent: [] });
            announce(`Added linked clause ${spell.links.length + 1}, triggered on impact.`);
          }}
        >
          + Linked clause
          <span className={styles.hintInline}>
            {totalLinks}/{LIMITS.linkedClauses}
          </span>
        </button>
      )}
    </section>
  );
}

function countLinks(links: readonly LinkedClause[]): number {
  return links.reduce((sum, link) => sum + 1 + countLinks(link.links), 0);
}

interface RowProps extends EditorProps {
  readonly path: ClausePath;
  readonly clause: Clause;
  readonly link: LinkedClause | null;
  readonly totalLinks: number;
  readonly siblings?: number;
}

function ClauseRow(props: RowProps) {
  const { path, clause, link, dispatch, spell, totalLinks, siblings = 0 } = props;
  const announce = useAnnounce();
  const key = path.join('.') || 'primary';
  const index = path[path.length - 1] ?? 0;
  const isLink = link !== null;

  return (
    <li
      className={styles.clause}
      data-depth={path.length}
      data-highlight={props.highlight === key || undefined}
      onMouseEnter={() => props.onHighlight(key)}
      onMouseLeave={() => props.onHighlight(null)}
      onFocusCapture={() => props.onHighlight(key)}
    >
      <div className={styles.clauseHeader}>
        <h3 className={styles.clauseTitle}>{isLink ? `Linked clause ${path.map((i) => i + 1).join('.')}` : 'Primary clause'}</h3>
        {isLink && (
          <div className={styles.linkTools}>
            <button
              type="button"
              aria-label={`Move ${clauseLabel(path)} earlier`}
              disabled={index === 0}
              onClick={() => {
                dispatch({ type: 'move_link', path, to: index - 1 });
                announce(`Moved ${clauseLabel(path)} earlier. It now resolves before its neighbour.`);
              }}
            >
              ↑
            </button>
            <button
              type="button"
              aria-label={`Move ${clauseLabel(path)} later`}
              disabled={index >= siblings - 1}
              onClick={() => {
                dispatch({ type: 'move_link', path, to: index + 1 });
                announce(`Moved ${clauseLabel(path)} later.`);
              }}
            >
              ↓
            </button>
            <button
              type="button"
              aria-label={`Remove ${clauseLabel(path)}`}
              onClick={() => {
                dispatch({ type: 'remove_link', path });
                announce(`Removed ${clauseLabel(path)}.`);
              }}
            >
              Remove
            </button>
          </div>
        )}
      </div>

      {link && (
        <div className={styles.linkLine}>
          <Slot {...props} family="trigger" label="Trigger" filled={link.trigger ? [{ family: 'trigger', id: link.trigger }] : []} capacity={1} />
          {link.trigger === 'after_delay' && (
            <label className={styles.inlineField}>
              Delay
              <select
                id={`delay-${key}`}
                value={link.delay ?? 1}
                onChange={(e) => dispatch({ type: 'set_delay', path, delay: Number(e.target.value) })}
              >
                {[1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n} round{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(shows(props, 'conditions') || link.condition !== null) && <ConditionEditor path={path} condition={link.condition} dispatch={dispatch} />}
        </div>
      )}

      <div className={styles.slotLine}>
        <Slot {...props} family="form" label="Form" filled={clause.form ? [{ family: 'form', id: clause.form }] : []} capacity={1} />
        <span className={styles.of} aria-hidden="true">
          of
        </span>
        <Slot {...props} family="source" label="Source" filled={clause.source ? [{ family: 'source', id: clause.source }] : []} capacity={1} />
      </div>
      {(shows(props, 'behaviors') || clause.behaviors.length > 0) && (
        <div className={styles.slotLine}>
          <Slot
            {...props}
            family="behavior"
            label="Behavior"
            filled={clause.behaviors.map((id) => ({ family: 'behavior', id }))}
            capacity={LIMITS.behaviorsPerClause}
          />
        </div>
      )}
      {(shows(props, 'inflections') || clause.inflections.length > 0) && (
        <div className={styles.slotLine}>
          <Slot
            {...props}
            family="inflection"
            label="Inflection"
            filled={clause.inflections.map((id) => ({ family: 'inflection', id }))}
            capacity={LIMITS.inflectionsPerClause}
          />
        </div>
      )}

      {isLink && path.length < LIMITS.linkDepth && shows(props, 'links') && (
        <button
          type="button"
          className={styles.addNested}
          disabled={totalLinks >= LIMITS.linkedClauses}
          onClick={() => {
            dispatch({ type: 'add_link', parent: path });
            announce(`Added a nested link under ${clauseLabel(path)}.`);
          }}
        >
          + Nested link
        </button>
      )}

      {(link?.links.length ?? 0) > 0 && (
        <ol className={styles.clauseList}>
          {link!.links.map((child, i) => (
            <ClauseRow key={i} {...props} path={[...path, i]} clause={child.clause} link={child} siblings={link!.links.length} />
          ))}
        </ol>
      )}

      {!isLink && spell.links.length > 0 && (
        <ol className={styles.clauseList}>
          {spell.links.map((child, i) => (
            <ClauseRow key={i} {...props} path={[i]} clause={child.clause} link={child} siblings={spell.links.length} />
          ))}
        </ol>
      )}
    </li>
  );
}

interface SlotProps extends RowProps {
  readonly family: Family;
  readonly label: string;
  readonly filled: readonly Glyph[];
  readonly capacity: number;
}

function Slot({ path, family, label, filled, capacity, spell, armed, dragging, dispatch, onFocusSlot }: SlotProps) {
  const announce = useAnnounce();
  const { setNodeRef, isOver } = useDroppable({ id: slotId(path, family), data: { path, family } });

  const candidate = isOver && dragging?.family === family ? dragging : armed?.family === family ? armed : null;
  const preview = candidate ? previewDrop(spell, path, candidate) : null;
  const where = clauseLabel(path);

  const place = (glyph: Glyph) => {
    const result = previewDrop(spell, path, glyph);
    if (!result.allowed) {
      announce(result.reason ? `Can't place ${glyphInfo(glyph).name}: ${result.reason}` : `${glyphInfo(glyph).name} is already there.`);
      return;
    }
    if (!dispatch({ type: 'place', path, glyph })) return;
    announce(`Placed ${glyphInfo(glyph).name} on the ${where}: ${signed(result.diff.mana)} mana, ${signed(result.diff.instability)} instability.`);
  };

  const hasRoom = filled.length < capacity;
  // A full single slot only offers replacement while you're holding something that fits.
  const replaces = capacity === 1 && filled.length === 1 && armed?.family === family;

  return (
    <div
      ref={setNodeRef}
      className={styles.slot}
      data-family={family}
      data-over={isOver || undefined}
      data-refused={(preview && !preview.allowed) || undefined}
      data-candidate={candidate !== null || undefined}
      role="group"
      aria-label={`${label}${capacity > 1 ? `s (${filled.length} of ${capacity})` : ''} for the ${where}`}
    >
      {filled.map((glyph) => (
        <span key={glyph.id} className={styles.filled}>
          <GlyphChip glyph={glyph} compact dragFrom={`slot:${path.join('.')}`} onActivate={() => onFocusSlot(path, family)} />
          <button
            type="button"
            className={styles.removeGlyph}
            aria-label={`Remove ${glyphInfo(glyph).name} from the ${where}`}
            onClick={() => {
              dispatch({ type: 'remove', path, glyph });
              announce(`Removed ${glyphInfo(glyph).name} from the ${where}.`);
            }}
          >
            ×
          </button>
        </span>
      ))}

      {(hasRoom || replaces) && (
        <button
          type="button"
          className={styles.emptySlot}
          data-replace={replaces || undefined}
          onClick={() => (armed?.family === family ? place(armed) : onFocusSlot(path, family))}
          onFocus={() => onFocusSlot(path, family)}
        >
          {armed?.family === family ? (replaces ? `Replace with ${glyphInfo(armed).name}` : `Place ${glyphInfo(armed).name}`) : `+ ${label}`}
        </button>
      )}

      {preview && (
        <span className={styles.dropPreview} data-refused={!preview.allowed || undefined} role="note">
          {preview.allowed ? (
            <>
              {signed(preview.diff.mana)} mana · {signed(preview.diff.instability)} instability
              {preview.diff.ap !== 0 && ` · ${signed(preview.diff.ap)} AP`}
              {preview.paradoxAfter !== preview.paradoxBefore &&
                ` · Paradox ${Math.round(preview.paradoxBefore * 100)}% → ${Math.round(preview.paradoxAfter * 100)}%`}
            </>
          ) : (
            (preview.reason ?? 'Already here.')
          )}
        </span>
      )}
    </div>
  );
}

// -------------------------------------------------------------- conditions

const STATUS_CHOICES: readonly StatusId[] = ['wet', 'burning', 'chill', 'frozen', 'shocked', 'staggered', 'exposed'];
const TERRAIN_CHOICES: readonly TerrainTag[] = ['puddle', 'ice', 'flames', 'oil', 'rubble', 'steam', 'smoke'];

type ConditionKind = 'none' | Condition['kind'];

function ConditionEditor({ path, condition, dispatch }: { path: ClausePath; condition: Condition | null; dispatch: Dispatch<WorkshopAction> }) {
  const key = path.join('.');
  const kind: ConditionKind = condition?.kind ?? 'none';
  const set = (next: Condition | null) => dispatch({ type: 'set_condition', path, condition: next });

  const changeKind = (next: ConditionKind) => {
    switch (next) {
      case 'none':
        return set(null);
      case 'target_status':
        return set({ kind: next, status: 'wet', consume: false });
      case 'target_terrain':
      case 'anchor_terrain':
        return set({ kind: next, terrain: 'puddle', consume: false });
      case 'target_is':
        return set({ kind: next, relation: 'enemy' });
      case 'target_below_half':
      case 'caster_overflowing':
        return set({ kind: next });
    }
  };

  return (
    <fieldset className={styles.condition}>
      <legend className="visually-hidden">Condition for {clauseLabel(path)}</legend>
      <label className={styles.inlineField}>
        If
        <select id={`condition-${key}`} value={kind} onChange={(e) => changeKind(e.target.value as ConditionKind)}>
          <option value="none">always</option>
          <option value="target_status">target has status</option>
          <option value="target_terrain">target stands on</option>
          <option value="anchor_terrain">tile has</option>
          <option value="target_is">target is</option>
          <option value="target_below_half">target below half health</option>
          <option value="caster_overflowing">you are Overflowing</option>
        </select>
      </label>

      {condition?.kind === 'target_status' && (
        <select
          id={`condition-status-${key}`}
          aria-label="Status"
          value={condition.status}
          onChange={(e) => set({ ...condition, status: e.target.value as StatusId })}
        >
          {STATUS_CHOICES.map((s) => (
            <option key={s} value={s}>
              {STATUS_NAMES[s]}
            </option>
          ))}
        </select>
      )}
      {(condition?.kind === 'target_terrain' || condition?.kind === 'anchor_terrain') && (
        <select
          id={`condition-terrain-${key}`}
          aria-label="Terrain"
          value={condition.terrain}
          onChange={(e) => set({ ...condition, terrain: e.target.value as TerrainTag })}
        >
          {TERRAIN_CHOICES.map((t) => (
            <option key={t} value={t}>
              {TERRAIN_NAMES[t]}
            </option>
          ))}
        </select>
      )}
      {condition?.kind === 'target_is' && (
        <select
          id={`condition-relation-${key}`}
          aria-label="Relation"
          value={condition.relation}
          onChange={(e) => set({ ...condition, relation: e.target.value as typeof condition.relation })}
        >
          <option value="enemy">an enemy</option>
          <option value="ally">an ally</option>
          <option value="construct">a construct</option>
          <option value="anchored">Anchored</option>
          <option value="higher_ground">on higher ground</option>
        </select>
      )}
      {condition && 'consume' in condition && (
        <label className={styles.inlineField}>
          <input
            type="checkbox"
            id={`condition-consume-${key}`}
            checked={condition.consume}
            onChange={(e) => set({ ...condition, consume: e.target.checked })}
          />
          consume it (+3 potency)
        </label>
      )}
      {condition && <span className={styles.hintInline}>half mana</span>}
    </fieldset>
  );
}
