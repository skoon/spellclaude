'use client';

import { DISCIPLINES, type DisciplineId, type Session } from '@engine/api';
import { useState } from 'react';
import styles from './expedition.module.css';

interface TitleProps {
  readonly session: Session;
  readonly problems: readonly { readonly key: string; readonly text: string }[];
  readonly saveError: string | null;
  readonly onContinue: () => void;
  readonly onBegin: (discipline: DisciplineId) => void;
  readonly onDiscard: (key: string) => void;
  readonly onCodex: () => void;
  readonly onPractice: () => void;
}

export function Title({ session, problems, saveError, onContinue, onBegin, onDiscard, onCodex, onPractice }: TitleProps) {
  const run = session.run && session.run.stage.kind !== 'over' ? session.run : null;
  const [confirming, setConfirming] = useState<DisciplineId | null>(null);
  const begin = (id: DisciplineId) => (run && confirming !== id ? setConfirming(id) : onBegin(id));

  return (
    <section className={`${styles.screen} ${styles.titleScreen}`} aria-labelledby="title">
      <header className={styles.masthead}>
        <p className={styles.eyebrow}>A turn-based tactical roguelike</p>
        <h1 id="title" className={styles.logo} tabIndex={-1}>
          Palimpsest
        </h1>
        <p className={styles.prose}>Write your own spells from the broken grammar of magic, and take them down into the Drowned Archive.</p>
      </header>

      {problems.map((p) => (
        <div key={p.key} className={styles.warning} role="alert">
          <p>{p.text} It has been left untouched.</p>
          <button type="button" onClick={() => onDiscard(p.key)}>
            Discard it
          </button>
        </div>
      ))}
      {saveError && (
        <p className={styles.warning} role="alert">
          {saveError}
        </p>
      )}

      {run && (
        <section className={styles.panel} aria-labelledby="continue-title">
          <h2 id="continue-title" className={styles.panelTitle}>
            Expedition in progress
          </h2>
          <p>
            {DISCIPLINES[run.discipline].name} · {run.visited.length} of {run.map.layers} pages · {run.hp}/{run.maxHp} HP · {run.ink} Ink
          </p>
          <div className={styles.actions}>
            <button type="button" data-primary onClick={onContinue}>
              Continue
            </button>
          </div>
        </section>
      )}

      <section className={styles.panel} aria-labelledby="begin-title">
        <h2 id="begin-title" className={styles.panelTitle}>
          New expedition
        </h2>
        {run && <p className={styles.muted}>Beginning a new expedition abandons the one in progress.</p>}
        <ul className={styles.options}>
          {Object.values(DISCIPLINES).map((d) => {
            const owned = session.profile.disciplines.includes(d.id);
            return (
              <li key={d.id}>
                <button type="button" disabled={!owned} onClick={() => begin(d.id)}>
                  <strong>{confirming === d.id ? `Abandon the current run and begin as ${d.name}` : `Begin as ${d.name}`}</strong>
                  <span>{d.summary}</span>
                  {!owned && <span className={styles.muted}>Unlock in the Codex for {d.cost} Insight.</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <div className={styles.actions}>
        <button type="button" onClick={onCodex}>
          Codex · {session.profile.insight} Insight
        </button>
        <button type="button" onClick={onPractice}>
          Practice: the Scriptorium and the Reading Room
        </button>
      </div>
    </section>
  );
}
