'use client';

import { TEMPLATES, analyze, type Incantation, type SpellTemplate } from '@engine/api';
import { useRef, type Dispatch } from 'react';
import { useAnnounce } from '../announcer';
import type { WorkshopAction } from '@/lib/workshop';
import styles from './scriptorium.module.css';

interface GrimoireProps {
  readonly grimoire: readonly Incantation[];
  readonly active: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly dispatch: Dispatch<WorkshopAction>;
}

export function Grimoire({ grimoire, active, canUndo, canRedo, dispatch }: GrimoireProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const announce = useAnnounce();

  const applyTemplate = (template: SpellTemplate) => {
    dispatch({ type: 'replace', incantation: template.incantation });
    dialog.current?.close();
    announce(`Started from the ${template.name} template. Empty slots show what kind of glyph fits.`);
  };

  return (
    <nav className={styles.grimoire} aria-label="Grimoire">
      <h2 className={styles.panelTitle}>Grimoire</h2>
      <ol className={styles.grimoireSlots}>
        {grimoire.map((spell, i) => {
          const a = analyze(spell);
          return (
            <li key={i}>
              <button type="button" aria-current={i === active ? 'true' : undefined} onClick={() => dispatch({ type: 'open', index: i })}>
                <span className={styles.slotNumber}>{i + 1}</span>
                <span className={styles.slotName}>{a.name}</span>
                <span className={styles.slotState} data-ok={a.validation.castable || undefined}>
                  {a.validation.castable ? `${a.price.mana} mana` : a.validation.errors.length > 0 ? 'unfinished' : 'sealed'}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className={styles.grimoireTools}>
        <button type="button" onClick={() => dialog.current?.showModal()}>
          Templates…
        </button>
        <button type="button" disabled={!canUndo} onClick={() => dispatch({ type: 'undo' })}>
          Undo
        </button>
        <button type="button" disabled={!canRedo} onClick={() => dispatch({ type: 'redo' })}>
          Redo
        </button>
      </div>

      <dialog ref={dialog} className={styles.dialog} aria-labelledby="templates-title">
        <h2 id="templates-title">Start from a template</h2>
        <p className={styles.hint}>This replaces the open spell. Undo brings it back.</p>
        <ul className={styles.templateList}>
          {TEMPLATES.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => applyTemplate(t)}>
                <strong>{t.name}</strong>
                <span>{t.teaches}</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => dialog.current?.close()}>
          Cancel
        </button>
      </dialog>
    </nav>
  );
}
