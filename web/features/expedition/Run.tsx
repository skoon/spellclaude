'use client';

import {
  FEATURE_TEXT,
  SCRIPTORIUM_REST,
  buyWare,
  chooseCache,
  chooseDiscovery,
  dismantleGlyph,
  leaveMerchant,
  encounterAction,
  enterNode,
  leaveScriptorium,
  nodeById,
  ownedGlyphs,
  restAtScriptorium,
  reviseSpell,
  rewriteGrimoire,
  setFullGrammar,
  skipMarginNote,
  takeLoot,
  visibleFeatures,
  type EncounterAction,
  type EncounterState,
  type ExpeditionState,
  type Feature,
  type Incantation,
  type RunStep,
  type Session,
} from '@engine/api';
import { useEffect, useRef, useState } from 'react';
import { useAnnounce } from '../announcer';
import { Battle, type BattleStep } from '../battle/Battle';
import { Scriptorium } from '../scriptorium/Scriptorium';
import { NODE_LABELS } from '@/lib/expedition';
import { reason } from '@/lib/format';
import { hasAuthored } from '@/lib/telemetry';
import { useTelemetry } from '../telemetry/Telemetry';
import { Cache } from './Cache';
import { Discovery } from './Discovery';
import { Merchant } from './Merchant';
import { FolioMap } from './FolioMap';
import { Loot } from './Loot';
import { RunOver } from './RunOver';
import styles from './expedition.module.css';

interface RunProps {
  readonly session: Session & { run: ExpeditionState };
  readonly onSession: (session: Session) => void;
  readonly onTitle: () => void;
  /** Leave a finished expedition: clears it and returns to the title. */
  readonly onFinish: () => void;
}

/**
 * The expedition's screens, one per stage of the run. Every choice goes
 * through the engine's session functions; a refusal is announced and changes
 * nothing.
 */
export function Run({ session, onSession, onTitle, onFinish }: RunProps) {
  const run = session.run;
  const announce = useAnnounce();
  const measure = useTelemetry();
  const latest = useRef(session);
  latest.current = session;
  // A finished fight stays on screen until its outcome has been read.
  const [lingering, setLingering] = useState(false);
  // What the last step revealed of the grammar, shown until dismissed.
  const [unveiled, setUnveiled] = useState<readonly Feature[]>([]);
  const container = useRef<HTMLDivElement>(null);
  const screen = lingering ? 'encounter' : run.stage.kind;

  useEffect(() => {
    container.current?.querySelector<HTMLElement>('h1[tabindex="-1"]')?.focus();
  }, [screen, run.position]);

  const apply = (step: RunStep, message: string): boolean => {
    if (step.rejection) {
      announce(`Can't do that: ${reason(step.rejection)}.`);
      return false;
    }
    latest.current = step.session as typeof session;
    onSession(step.session);
    if (step.revealed.length > 0) setUnveiled(step.revealed);
    const news = step.revealed.map((f) => `New in your grimoire: ${FEATURE_TEXT[f].name}.`).join(' ');
    if (message || news) announce([message, news].filter(Boolean).join(' '));
    return true;
  };

  const editing = {
    features: visibleFeatures(session.profile),
    grammar: { full: session.profile.fullGrammar, onChange: (full: boolean) => apply(setFullGrammar(latest.current, full), full ? 'Showing the full grammar.' : 'Showing only what you have learned.') },
  };

  const fight = (state: EncounterState, action: EncounterAction): BattleStep => {
    const step = encounterAction(latest.current, action);
    if (step.rejection) return { state, events: [], rejection: step.rejection };
    latest.current = step.session as typeof session;
    onSession(step.session);
    const next = step.session.run!;
    if (next.stage.kind !== 'encounter') setLingering(true);
    if (next.stage.kind === 'over' && next.stage.outcome === 'victory') measure({ kind: 'win', run: next.seed });
    return { state: next.encounter!, events: step.events, rejection: null };
  };

  const commit = (step: RunStep): string | null => (apply(step, '') ? null : reason(step.rejection!));

  return (
    <div ref={container}>
      {unveiled.length > 0 && (
        <aside className={styles.unveiled} aria-labelledby="unveiled-title">
          <h2 id="unveiled-title" className={styles.panelTitle}>
            New in your grimoire
          </h2>
          {unveiled.map((f) => (
            <p key={f}>
              <strong>{FEATURE_TEXT[f].name}.</strong> {FEATURE_TEXT[f].text}
            </p>
          ))}
          <button type="button" onClick={() => setUnveiled([])}>
            Got it
          </button>
        </aside>
      )}
      {screen === 'map' && (
        <FolioMap
          run={run}
          onTitle={onTitle}
          onEnter={(n) => {
            const step = enterNode(session, n.id);
            if (apply(step, `${NODE_LABELS[n.kind]}.`) && step.session.run!.stage.kind === 'encounter') {
              measure({ kind: 'authored', run: run.seed, fight: step.session.run!.fights, authored: hasAuthored(run.grimoire) });
            }
          }}
        />
      )}

      {screen === 'encounter' && run.encounter && (
        <Battle
          key={run.position ?? 'fight'}
          start={{ state: run.encounter, events: [], rejection: null }}
          act={fight}
          eyebrow={`Drowned Archive · ${NODE_LABELS[nodeById(run.map, run.position!).kind]} · layer ${nodeById(run.map, run.position!).layer + 1}`}
          onContinue={() => setLingering(false)}
          measured={run.seed}
        />
      )}

      {screen === 'loot' && run.stage.kind === 'loot' && (
        <Loot key={`${run.position}-loot`} run={run} loot={run.stage} onTake={(dismantle) => apply(takeLoot(session, dismantle), 'Taken.')} />
      )}

      {screen === 'margin_note' && (
        <Scriptorium
          key={`${run.position}-margin`}
          {...editing}
          expedition={{
            grimoire: run.grimoire,
            owned: ownedGlyphs(run.satchel, run.grimoire),
            heading: 'Margin Note',
            instructions: run.lesson ?? 'One free revision after the fight: add, remove or swap one glyph in one spell. Renaming is free.',
            commitLabel: 'Keep this revision',
            onCommit: (grimoire: readonly Incantation[]) => commit(reviseSpell(latest.current, grimoire)),
            actions: (
              <button type="button" onClick={() => apply(skipMarginNote(latest.current), 'Margin Note skipped.')}>
                Skip the Margin Note
              </button>
            ),
          }}
        />
      )}

      {screen === 'merchant' && run.stage.kind === 'merchant' && (
        <Merchant
          run={run}
          shop={run.stage}
          onBuy={(i) => apply(buyWare(latest.current, i), 'Bought.')}
          onSell={(i) => apply(dismantleGlyph(latest.current, i), 'Sold.')}
          onLeave={() => apply(leaveMerchant(latest.current), 'Back to the map.')}
        />
      )}

      {screen === 'cache' && run.stage.kind === 'cache' && <Cache run={run} glyphs={run.stage.glyphs} onChoose={(i) => apply(chooseCache(latest.current, i), 'Chosen.')} />}

      {screen === 'discovery' && run.stage.kind === 'discovery' && <Discovery run={run} event={run.stage.event} onChoose={(i) => apply(chooseDiscovery(session, i), 'Chosen.')} />}

      {screen === 'scriptorium' && run.stage.kind === 'scriptorium' && (
        <Scriptorium
          key={`${run.position}-scriptorium`}
          {...editing}
          expedition={{
            grimoire: run.grimoire,
            owned: ownedGlyphs(run.satchel, run.grimoire),
            heading: 'A Scriptorium',
            instructions: `${run.lesson ?? 'Rewrite anything, from the glyphs you own.'} Keep the grimoire before you leave; unkept changes stay on the desk. HP ${run.hp}/${run.maxHp}.`,
            commitLabel: 'Keep this grimoire',
            onCommit: (grimoire: readonly Incantation[]) => commit(rewriteGrimoire(latest.current, grimoire)),
            actions: (
              <>
                <button type="button" disabled={run.stage.rested} onClick={() => apply(restAtScriptorium(latest.current), 'Rested.')}>
                  {run.stage.rested ? 'Rested' : `Rest: recover ${Math.round(run.maxHp * SCRIPTORIUM_REST)} HP`}
                </button>
                <button type="button" onClick={() => apply(leaveScriptorium(latest.current), 'Back to the map.')}>
                  Leave the Scriptorium
                </button>
              </>
            ),
          }}
        />
      )}

      {screen === 'over' && <RunOver run={run} onTitle={onFinish} onLearned={(yes) => measure({ kind: 'learned', run: run.seed, yes })} />}
    </div>
  );
}
