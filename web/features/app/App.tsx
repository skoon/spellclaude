'use client';

import {
  abandonExpedition,
  beginReadingRoom,
  encounterAct,
  setFullGrammar,
  startExpedition,
  unlockDiscipline,
  visibleFeatures,
  type DisciplineId,
  type ExpeditionState,
  type Feature,
  type Incantation,
  type Session,
} from '@engine/api';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Announcer, useAnnounce } from '../announcer';
import { Battle } from '../battle/Battle';
import { Codex } from '../expedition/Codex';
import { Help } from '../help/Help';
import { Run } from '../expedition/Run';
import { Title } from '../expedition/Title';
import { Scriptorium } from '../scriptorium/Scriptorium';
import { reason } from '@/lib/format';
import { RUN_KEY, discardSave, loadSession, saveSession, type Loaded } from '@/lib/storage';
import { emptyTelemetry, loadTelemetry, saveTelemetry, type Telemetry, type TelemetryRecord } from '@/lib/telemetry';
import { TelemetryProvider } from '../telemetry/Telemetry';
import shell from '../shell/shell.module.css';
import styles from './app.module.css';

type View = 'title' | 'run' | 'codex' | 'practice';

export function App() {
  return (
    <Announcer>
      <Shell />
      <Help />
    </Announcer>
  );
}

/**
 * The client's shell: loads the saved profile and run once on mount, saves
 * after every change, and switches between the title, the expedition, the
 * Codex and free practice.
 */
function Shell() {
  const [session, setSession] = useState<Session | null>(null);
  const [problems, setProblems] = useState<Loaded['problems']>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [view, setView] = useState<View>('title');
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [telemetryProblem, setTelemetryProblem] = useState<string | null>(null);
  const announce = useAnnounce();

  // Storage only exists in the browser, so the first render is a neutral placeholder.
  useEffect(() => {
    const loaded = loadSession(window.localStorage);
    setSession(loaded.session);
    setProblems(loaded.problems);
    const measured = loadTelemetry(window.localStorage);
    setTelemetry(measured.telemetry);
    setTelemetryProblem(measured.problem);
  }, []);

  useEffect(() => {
    // Unreadable stored telemetry is left alone rather than overwritten.
    if (!telemetry || telemetryProblem?.startsWith('Stored')) return;
    setTelemetryProblem(saveTelemetry(window.localStorage, telemetry));
  }, [telemetry, telemetryProblem]);

  useEffect(() => {
    document.querySelector<HTMLElement>('h1[tabindex="-1"]')?.focus();
  }, [view]);

  const record = useCallback((r: TelemetryRecord) => setTelemetry((t) => ({ ...(t ?? emptyTelemetry()), records: [...(t ?? emptyTelemetry()).records, r] })), []);

  useEffect(() => {
    if (!session) return;
    // A save that could not be read is never overwritten until the player decides what to do with it.
    const untouchable = new Set(problems.map((p) => p.key));
    setSaveError(saveSession(window.localStorage, session, untouchable));
  }, [session, problems]);

  if (!session || !telemetry) {
    return <p className={styles.loading}>Opening the Folio…</p>;
  }

  const begin = (discipline: DisciplineId) => {
    // The title screen has already asked before abandoning a run in progress.
    const base = session.run ? abandonExpedition(session).session : session;
    const step = startExpedition(base, discipline, `${Date.now()}`);
    if (step.rejection) return announce(`Can't begin: ${reason(step.rejection)}.`);
    setProblems((current) => current.filter((p) => p.key !== RUN_KEY));
    setSession(step.session);
    setView('run');
  };

  const discard = (key: string) => {
    discardSave(window.localStorage, key);
    setProblems((current) => current.filter((p) => p.key !== key));
    announce('Discarded.');
  };

  const unlock = (id: DisciplineId) => {
    const step = unlockDiscipline(session, id);
    if (step.rejection) return announce(`Can't unlock: ${reason(step.rejection)}.`);
    setSession(step.session);
    announce('Unlocked.');
  };

  if (view === 'run' && session.run) {
    return (
      <TelemetryProvider record={record}>
        <Run
          session={session as Session & { run: ExpeditionState }}
          onSession={setSession}
          onTitle={() => setView('title')}
          onFinish={() => {
            setSession(abandonExpedition(session).session);
            setView('title');
          }}
        />
      </TelemetryProvider>
    );
  }
  if (view === 'codex') {
    return (
      <Codex
        profile={session.profile}
        telemetry={telemetry}
        telemetryProblem={telemetryProblem}
        onClearTelemetry={() => {
          setTelemetryProblem(null);
          setTelemetry(emptyTelemetry());
          announce('Playtest data cleared.');
        }}
        onUnlock={unlock}
        onBack={() => setView('title')}
      />
    );
  }
  if (view === 'practice') {
    return (
      <Practice
        features={visibleFeatures(session.profile)}
        grammar={{ full: session.profile.fullGrammar, onChange: (full) => setSession(setFullGrammar(session, full).session) }}
        onTitle={() => setView('title')}
      />
    );
  }
  return (
    <Title
      session={session}
      problems={problems}
      saveError={[saveError, telemetryProblem].filter(Boolean).join(' ') || null}
      onContinue={() => setView('run')}
      onBegin={begin}
      onDiscard={discard}
      onCodex={() => setView('codex')}
      onPractice={() => setView('practice')}
    />
  );
}

/**
 * Free practice: the full editor with every glyph, and the Reading Room to
 * try the grimoire in. The Scriptorium stays mounted (hidden) during a fight,
 * so edits and undo history are exactly as you left them.
 */
interface PracticeProps {
  readonly features: readonly Feature[];
  readonly grammar: { readonly full: boolean; readonly onChange: (full: boolean) => void };
  readonly onTitle: () => void;
}

function Practice({ features, grammar, onTitle }: PracticeProps) {
  const [grimoire, setGrimoire] = useState<readonly Incantation[] | null>(null);
  const start = useMemo(() => (grimoire ? beginReadingRoom(grimoire) : null), [grimoire]);
  return (
    <>
      <div hidden={grimoire !== null}>
        <Scriptorium
          onEnterBattle={setGrimoire}
          features={features}
          grammar={grammar}
          navigation={
            <button type="button" className={shell.button} onClick={onTitle}>
              Title screen
            </button>
          }
        />
      </div>
      {grimoire && start && (
        <Battle
          start={start}
          act={encounterAct}
          eyebrow="Practice · The Reading Room"
          restart={() => beginReadingRoom(grimoire)}
          onLeave={() => setGrimoire(null)}
        />
      )}
    </>
  );
}
