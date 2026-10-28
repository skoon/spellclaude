'use client';

import { frames, type CodexRecord, type ExpeditionState, type ResolutionFrame } from '@engine/api';
import { useState } from 'react';
import { describeReaction } from '@/lib/expedition';
import { narrate } from '@/lib/format';
import { glyphInfo, parseGlyphKey } from '@/lib/glyphs';
import { PageHeader } from '../shell/PageHeader';
import styles from './expedition.module.css';

interface RunOverProps {
  readonly run: ExpeditionState;
  readonly onTitle: () => void;
  /** The playtest question after a death. */
  readonly onLearned: (yes: boolean) => void;
}

const STEP: Readonly<Record<ResolutionFrame['step'], string>> = {
  setup: 'Begin',
  strike: 'Strike',
  afflict: 'Afflict',
  move: 'Move',
  shape: 'Shape',
  settle: 'Settle',
  echo: 'Echo',
};

/** The end of an expedition: the Warden silenced, or the Post-Mortem (GAME_DESIGN.md §4.6). */
export function RunOver({ run, onTitle, onLearned }: RunOverProps) {
  const [answered, setAnswered] = useState(false);
  const won = run.stage.kind === 'over' && run.stage.outcome === 'victory';
  const fell = !run.encounter?.battle.units.find((u) => u.id === run.encounter?.player)?.alive;
  return (
    <section className={styles.screen} aria-labelledby="over-title">
      <PageHeader
        eyebrow={won ? 'The Drowned Archive' : 'Post-Mortem'}
        title={won ? 'The Drowned Lexicon is silenced' : fell ? 'The Apostate falls' : 'The expedition ends'}
        titleId="over-title"
      />

      {won ? (
        <p className={styles.prose}>
          The water stills. You leave the Archive with {run.hp} of {run.maxHp} HP, {run.ink} Ink, and a grimoire of your own writing.
        </p>
      ) : (
        run.postmortem && <PostMortem run={run} />
      )}

      <Recorded recorded={run.recorded} insight={run.insightEarned} />

      {!won && (
        <div className={styles.panel} role="group" aria-label="Playtest question">
          {answered ? (
            <p className={styles.muted}>Thank you.</p>
          ) : (
            <>
              <p>Did you learn something you will use next run?</p>
              <div className={styles.actions}>
                {[true, false].map((yes) => (
                  <button
                    key={String(yes)}
                    type="button"
                    onClick={() => {
                      onLearned(yes);
                      setAnswered(true);
                    }}
                  >
                    {yes ? 'Yes' : 'No'}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div className={styles.actions}>
        <button type="button" data-primary onClick={onTitle}>
          Return to the title
        </button>
      </div>
    </section>
  );
}

function PostMortem({ run }: { run: ExpeditionState }) {
  const pm = run.postmortem!;
  const steps = frames(pm.chain);
  // A chain with no cast in it is a single blow: a strike, or burning, or the ground itself.
  const blow = !pm.chain.some((e) => e.kind === 'cast.begun');
  const [shown, setShown] = useState(steps.length - 1);
  const battle = run.encounter?.battle;

  return (
    <>
      <div className={styles.panel}>
        <p className={styles.lead}>{pm.cause}</p>
        <p className={styles.muted}>
          {pm.encounter}, round {pm.round}.
        </p>
        <p className={styles.margin}>“{pm.note}”</p>
      </div>

      {battle && steps.length > 0 && (
        <section className={styles.panel} aria-labelledby="chain-title">
          <h2 id="chain-title" className={styles.panelTitle}>
            The killing chain
          </h2>
          <div className={styles.stepper} role="group" aria-label="Step through the killing chain">
            <button type="button" onClick={() => setShown((i) => Math.max(0, i - 1))} disabled={shown === 0}>
              Previous step
            </button>
            <span aria-live="polite">
              {shown + 1} / {steps.length}
            </span>
            <button type="button" onClick={() => setShown((i) => Math.min(steps.length - 1, i + 1))} disabled={shown >= steps.length - 1}>
              Next step
            </button>
          </div>
          <ol className={styles.chain}>
            {steps.slice(0, shown + 1).map((f, i) => {
              const lines = f.events.map((e) => narrate(battle, e)).filter((l): l is string => l !== null);
              if (lines.length === 0 && i !== shown) return null;
              return (
                <li key={i} data-current={i === shown || undefined}>
                  <span className={styles.stepTag}>
                    {blow ? 'The blow' : `${f.path.length === 0 ? 'Primary' : `Link ${f.path.map((n) => n + 1).join('.')}`} · ${STEP[f.step]}`}
                  </span>
                  {lines.length > 0 ? (
                    <ul>
                      {lines.map((line, j) => (
                        <li key={j}>{line}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className={styles.muted}> nothing happens</span>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </>
  );
}

function Recorded({ recorded, insight }: { recorded: CodexRecord; insight: number }) {
  const total = recorded.reactions.length + recorded.enemies.length + recorded.glyphs.length;
  return (
    <section className={styles.panel} aria-labelledby="recorded-title">
      <h2 id="recorded-title" className={styles.panelTitle}>
        Recorded in the Codex · +{insight} Insight
      </h2>
      {total === 0 ? (
        <p className={styles.muted}>Nothing new this time.</p>
      ) : (
        <ul className={styles.recordList}>
          {recorded.enemies.map((name) => (
            <li key={`e:${name}`}>Enemy: {name}</li>
          ))}
          {recorded.reactions.map((key) => (
            <li key={`r:${key}`}>Reaction: {describeReaction(key)}</li>
          ))}
          {recorded.glyphs.map((key) => (
            <li key={`g:${key}`}>Glyph: {glyphInfo(parseGlyphKey(key)).name}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
