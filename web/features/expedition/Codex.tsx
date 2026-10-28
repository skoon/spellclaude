'use client';

import { DISCIPLINES, MARGINAL_NOTES, type DisciplineId, type Profile } from '@engine/api';
import { useState } from 'react';
import { summarise, type Telemetry } from '@/lib/telemetry';
import { describeReaction } from '@/lib/expedition';
import { glyphInfo, parseGlyphKey } from '@/lib/glyphs';
import { PageHeader } from '../shell/PageHeader';
import styles from './expedition.module.css';

interface CodexProps {
  readonly profile: Profile;
  readonly telemetry: Telemetry;
  readonly telemetryProblem: string | null;
  readonly onClearTelemetry: () => void;
  readonly onUnlock: (id: DisciplineId) => void;
  readonly onBack: () => void;
}

/** The Apostate's notebook: everything ever witnessed, and what Insight can buy (GAME_DESIGN.md §4.5). */
export function Codex({ profile, telemetry, telemetryProblem, onClearTelemetry, onUnlock, onBack }: CodexProps) {
  const { codex } = profile;
  return (
    <section className={styles.screen} aria-labelledby="codex-title">
      <PageHeader
        eyebrow="The Codex"
        title="What you have seen"
        titleId="codex-title"
        actions={
          <button type="button" onClick={onBack}>
            Title screen
          </button>
        }
      />

      <dl className={styles.status} aria-label="Progress">
        <div>
          <dt>Insight</dt>
          <dd>{profile.insight}</dd>
        </div>
        <div>
          <dt>Expeditions</dt>
          <dd>{profile.runs}</dd>
        </div>
        <div>
          <dt>Wardens</dt>
          <dd>{profile.wardensDefeated}</dd>
        </div>
      </dl>

      <section className={styles.panel} aria-labelledby="disciplines-title">
        <h2 id="disciplines-title" className={styles.panelTitle}>
          Disciplines
        </h2>
        <ul className={styles.options}>
          {Object.values(DISCIPLINES).map((d) => {
            const owned = profile.disciplines.includes(d.id);
            return (
              <li key={d.id}>
                <div className={styles.discipline}>
                  <strong>{d.name}</strong>
                  <span>{d.summary}</span>
                  {owned ? (
                    <span className={styles.muted}>Unlocked.</span>
                  ) : (
                    <button type="button" disabled={profile.insight < d.cost} onClick={() => onUnlock(d.id)}>
                      Unlock for {d.cost} Insight
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <Playtest telemetry={telemetry} problem={telemetryProblem} onClear={onClearTelemetry} />

      <div className={styles.columns}>
        <section aria-labelledby="codex-enemies">
          <h2 id="codex-enemies" className={styles.panelTitle}>
            Enemies ({codex.enemies.length})
          </h2>
          <ul className={styles.recordList}>
            {codex.enemies.map((name) => (
              <li key={name}>
                <strong>{name}</strong>
                {MARGINAL_NOTES[name] && <p className={styles.margin}>“{MARGINAL_NOTES[name]}”</p>}
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="codex-reactions">
          <h2 id="codex-reactions" className={styles.panelTitle}>
            Reactions ({codex.reactions.length})
          </h2>
          <ul className={styles.recordList}>
            {codex.reactions.map((key) => (
              <li key={key}>{describeReaction(key)}</li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="codex-glyphs">
          <h2 id="codex-glyphs" className={styles.panelTitle}>
            Glyphs ({codex.glyphs.length})
          </h2>
          <ul className={styles.recordList}>
            {codex.glyphs.map((key) => (
              <li key={key}>{glyphInfo(parseGlyphKey(key)).name}</li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  );
}

/** The five §9.1 measures against their targets, and the raw data to take away. Nothing leaves the browser unless you save it. */
function Playtest({ telemetry, problem, onClear }: { telemetry: Telemetry; problem: string | null; onClear: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const measures = summarise(telemetry);
  const exportJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(telemetry, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `palimpsest-playtest-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className={styles.panel} aria-labelledby="playtest-title">
      <h2 id="playtest-title" className={styles.panelTitle}>
        Playtest measures
      </h2>
      <p className={styles.muted}>Recorded only in this browser, from expeditions. {telemetry.records.length} records.</p>
      {problem && <p className={styles.warning}>{problem}</p>}
      <div className={styles.tableScroll}>
        <table className={styles.measures}>
          <thead>
            <tr>
              <th scope="col">Question</th>
              <th scope="col">Target</th>
              <th scope="col">So far</th>
              <th scope="col">Samples</th>
            </tr>
          </thead>
          <tbody>
            {measures.map((m) => (
              <tr key={m.question} data-met={m.met === null ? undefined : String(m.met)}>
                <th scope="row">{m.question}</th>
                <td>{m.target}</td>
                <td>{m.value === null ? 'No data yet' : `${m.value} · ${m.met ? 'on target' : 'below target'}`}</td>
                <td>{m.samples}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={styles.actions}>
        <button type="button" onClick={exportJson} disabled={telemetry.records.length === 0}>
          Save playtest data as JSON
        </button>
        {confirming ? (
          <>
            <button
              type="button"
              onClick={() => {
                onClear();
                setConfirming(false);
              }}
            >
              Clear it for good
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} disabled={telemetry.records.length === 0 && !problem}>
            Clear playtest data…
          </button>
        )}
      </div>
    </section>
  );
}
