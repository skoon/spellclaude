'use client';

import {
  STATUS_NAMES,
  describeLaw,
  encounterCast,
  hintsFor,
  type Hint,
  previewCast,
  reachable,
  spellStatuses,
  type BattleState,
  type Coord,
  type EncounterAction,
  type EncounterState,
  type EncounterStep,
  type Intent,
  type SpellStatus,
  type Unit,
} from '@engine/api';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Announcer, useAnnounce } from '../announcer';
import { Board, moveCursor, type Highlight } from '../board/Board';
import { usePlayback } from '../board/usePlayback';
import { Sigil } from '../sigil/Sigil';
import { TerrainLegend } from '../board/patterns';
import { PageHeader } from '../shell/PageHeader';
import shell from '../shell/shell.module.css';
import { describeTile, narrate, reason } from '@/lib/format';
import { spellKey } from '@/lib/telemetry';
import { useTelemetry } from '../telemetry/Telemetry';
import styles from './battle.module.css';

/** What the view needs back from an action: the new state, what happened, or why it was refused. */
export interface BattleStep {
  readonly state: EncounterState;
  readonly events: EncounterStep['events'];
  readonly rejection: string | null;
}

export interface BattleProps {
  /** The fight as it stands when the view opens: a fresh one, or a saved one mid-way. */
  readonly start: BattleStep;
  /** Carry out one player action. Practice calls the encounter directly; an expedition routes it through the run. */
  readonly act: (state: EncounterState, action: EncounterAction) => BattleStep;
  /** Shown above the room's name, e.g. "Drowned Archive · Skirmish". */
  readonly eyebrow: string;
  /** Practice only: begin the same fight again. */
  readonly restart?: () => BattleStep;
  /** Practice only: leave for the Scriptorium. */
  readonly onLeave?: () => void;
  /** An expedition: move on once the outcome has been read. */
  readonly onContinue?: () => void;
  /** An expedition's id, when its play is measured for the playtest. */
  readonly measured?: string;
}

/** Turn banners are motion: none in Tactical View, none under reduced motion. */
const bannersAllowed = (tactical: boolean): boolean => !tactical && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Battle(props: BattleProps) {
  return (
    <Announcer>
      <Encounter {...props} />
    </Announcer>
  );
}

type Mode = { kind: 'look' } | { kind: 'stride' } | { kind: 'cast'; slot: string } | { kind: 'strike' } | { kind: 'interact' };

interface LogLine {
  readonly id: number;
  readonly text: string;
}

const same = (a: Coord, b: Coord): boolean => a.x === b.x && a.y === b.y;
const adjacent = (a: Coord, b: Coord): boolean => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) === 1;
const unitAt = (battle: BattleState, c: Coord): Unit | undefined => battle.units.find((u) => u.alive && same(u, c));

/** Why the fight ended, as the engine put it. */
const endingOf = (events: BattleStep['events']): string | null => {
  const ended = events.find((e) => e.kind === 'encounter.ended');
  return ended?.kind === 'encounter.ended' ? ended.reason : null;
};

let nextLine = 0;
const toLines = (state: EncounterState, events: BattleStep['events']): LogLine[] =>
  events
    .map((e) => narrate(state.battle, e))
    .filter((t): t is string => t !== null)
    .map((text) => ({ id: nextLine++, text }));

function Encounter({ start, act: perform, eyebrow, restart: begin, onLeave, onContinue, measured }: BattleProps) {
  const [step, setStep] = useState<BattleStep>(start);
  const [log, setLog] = useState<LogLine[]>(() => toLines(step.state, step.events));
  const [mode, setMode] = useState<Mode>({ kind: 'look' });
  const [ending, setEnding] = useState<string | null>(() => endingOf(start.events));
  // Each kind of hint once per fight, newest first.
  const [hints, setHints] = useState<readonly Hint[]>([]);
  const measure = useTelemetry();
  const playback = usePlayback();
  // A banner sweeping across the board at each change of side; motion only, so never under reduced motion or in Tactical View.
  const [banner, setBanner] = useState<{ text: string; id: number; side: 'you' | 'archive' } | null>(null);
  const roundToHail = useRef<number | null>(start.state.battle.round);
  // Tactical View (GAME_DESIGN.md §5.2): flat icons and arrows, no animation. A toggle, not "hold Tab":
  // Tab is how keyboard users move between controls.
  const [tactical, setTactical] = useState(false);
  // "Did the spell do what you expected?" — asked after the first cast of each spell in a fight.
  const [question, setQuestion] = useState<string | null>(null);
  const asked = useRef(new Set<string>());
  const turnStarted = useRef(Date.now());
  const encounter = step.state;
  const battle = encounter.battle;
  const me = battle.units.find((u) => u.id === encounter.player)!;
  const [cursor, setCursor] = useState<Coord>({ x: me.x, y: me.y });
  const announce = useAnnounce();
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const logList = useRef<HTMLOListElement>(null);

  useEffect(() => heading.current?.focus(), []);
  // Once the enemy turn has finished playing, hail the new round.
  useEffect(() => {
    if (playback.playing || roundToHail.current === null) return;
    const round = roundToHail.current;
    roundToHail.current = null;
    if (bannersAllowed(tactical)) setBanner({ text: `Round ${round} · Your turn`, id: Date.now(), side: 'you' });
  }, [playback.playing, tactical]);
  useEffect(() => {
    if (encounter.outcome && !dialog.current?.open) dialog.current?.showModal();
  }, [encounter.outcome]);
  useEffect(() => {
    if (logList.current) logList.current.scrollTop = logList.current.scrollHeight;
  }, [log]);

  const spells = useMemo(() => spellStatuses(encounter), [encounter]);
  const myTurn = encounter.phase === 'player';
  const routes = useMemo(() => (mode.kind === 'stride' && myTurn ? reachable(battle, me) : null), [mode.kind, myTurn, battle, me]);
  const castPreview = useMemo(() => (mode.kind === 'cast' ? previewCast(battle, me.id, mode.slot, cursor) : null), [mode, battle, me.id, cursor]);
  const fixtureAtCursor = encounter.fixtures.find((f) => same(f, cursor));
  // What the cast would do to the ground: the half of a spell the unit list can't show.
  const terrainChanges = useMemo(
    () =>
      castPreview?.ok
        ? castPreview.events
            .filter((e) => e.kind === 'terrain.reacted')
            .map((e) => narrate(battle, e))
            .filter((l): l is string => l !== null)
        : [],
    [castPreview, battle],
  );

  // What a cast here would do to the enemies' plans: redirected, cancelled or unchanged.
  const intentShifts = useMemo(() => {
    if (mode.kind !== 'cast' || !castPreview?.ok) return [];
    const after = encounterCast(encounter, mode.slot, cursor, { forceParadox: 'none' });
    if (after.rejection) return [];
    return encounter.intents.flatMap((before) => {
      const next = after.state.intents.find((i) => i.unit === before.unit);
      const name = battle.units.find((u) => u.id === before.unit)!.name;
      if (!next) return [{ unit: before.unit, line: `${name}'s intent would be cancelled.` }];
      if (JSON.stringify(next.affected) !== JSON.stringify(before.affected) || next.kind !== before.kind) return [{ unit: before.unit, line: `${name}: ${next.description}` }];
      return [];
    });
  }, [mode, castPreview, encounter, cursor, battle.units]);

  const apply = (next: BattleStep, success: string) => {
    if (next.rejection) {
      announce(`Can't do that: ${reason(next.rejection)}.`);
      return;
    }
    if (!tactical) playback.play(next.events, encounter.battle, next.state.battle);
    setStep(next);
    setLog((lines) => [...lines, ...toLines(next.state, next.events)]);
    setEnding((current) => endingOf(next.events) ?? current);
    setMode({ kind: 'look' });
    setQuestion(null);
    const fresh = hintsFor(next.state, next.events).filter((h) => !hints.some((seen) => seen.id === h.id));
    if (fresh.length > 0) setHints((current) => [...fresh, ...current]);
    announce([success, ...fresh.map((h) => h.text)].filter(Boolean).join(' '));
  };

  const act = (target: Coord) => {
    playback.finish();
    setCursor(target);
    if (!myTurn) return;
    switch (mode.kind) {
      case 'look':
        return;
      case 'stride': {
        const path = routes?.get(`${target.x},${target.y}`);
        if (!path) return announce(`Can't reach (${target.x}, ${target.y}) this Stride.`);
        return apply(perform(encounter, { kind: 'stride', path }), `Moved to (${target.x}, ${target.y}).`);
      }
      case 'cast': {
        const spell = spells.find((s) => s.slot === mode.slot)!;
        const next = perform(encounter, { kind: 'cast', slot: mode.slot, target });
        const dealt = next.events.reduce((sum, e) => sum + (e.kind === 'damage' && e.unit !== me.id ? e.amount : 0), 0);
        apply(next, `Cast ${spell.name} at (${target.x}, ${target.y}): ${dealt} damage dealt.`);
        if (!next.rejection && measured) {
          const written = me.spells.find((s) => s.id === mode.slot)!.incantation;
          measure({ kind: 'cast', run: measured, spell: spellKey(written), name: spell.name });
          if (!asked.current.has(spell.name) && !next.state.outcome) {
            asked.current.add(spell.name);
            setQuestion(spell.name);
          }
        }
        return;
      }
      case 'strike':
        return apply(perform(encounter, { kind: 'strike', target }), `Struck at (${target.x}, ${target.y}).`);
      case 'interact': {
        const fixture = encounter.fixtures.find((f) => same(f, target));
        if (!fixture) return announce('Nothing to use there.');
        return apply(perform(encounter, { kind: 'interact', fixture: fixture.id }), `Used the ${fixture.label}.`);
      }
    }
  };

  const endTurn = () => {
    const next = perform(encounter, { kind: 'end_turn' });
    if (next.rejection) return announce(`Can't end the turn: ${reason(next.rejection)}.`);
    if (measured) measure({ kind: 'turn', run: measured, ms: Date.now() - turnStarted.current });
    turnStarted.current = Date.now();
    const hurt = next.events.reduce((sum, e) => sum + (e.kind === 'damage' && e.unit === me.id ? e.amount : 0), 0);
    apply(next, next.state.outcome ? '' : `Enemy turn over: you took ${hurt}. Round ${next.state.battle.round}, ${next.state.intents.length} intents revealed.`);
    if (next.state.outcome) return;
    roundToHail.current = next.state.battle.round;
    if (bannersAllowed(tactical)) setBanner({ text: 'The Archive moves', id: Date.now(), side: 'archive' });
  };

  const steady = () => apply(perform(encounter, { kind: 'steady' }), 'Steadied.');

  const restart = () => {
    if (!begin) return;
    dialog.current?.close();
    const fresh = begin();
    setStep(fresh);
    setLog(toLines(fresh.state, fresh.events));
    setEnding(null);
    setHints([]);
    setMode({ kind: 'look' });
    const player = fresh.state.battle.units.find((u) => u.id === fresh.state.player)!;
    setCursor({ x: player.x, y: player.y });
    announce(`${fresh.state.name}: the fight begins again.`);
  };

  const toggleTactical = () => {
    playback.finish();
    announce(tactical ? 'Tactical View off.' : 'Tactical View: flat marks, intent arrows and numbers.');
    setTactical(!tactical);
  };

  const choose = (next: Mode) => {
    setMode(next);
    const label = next.kind === 'cast' ? spells.find((s) => s.slot === next.slot)?.name : next.kind;
    announce(next.kind === 'look' ? 'Looking.' : `${label}: choose a tile.`);
  };

  const onBoardKey = (event: KeyboardEvent<HTMLDivElement>) => {
    playback.finish();
    const moved = moveCursor(event, cursor, battle);
    if (moved) {
      event.preventDefault();
      setCursor(moved);
      announce(`(${moved.x}, ${moved.y}): ${describeTile(battle, moved)}.`);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      act(cursor);
    }
  };

  const onShortcut = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const slot = /^[1-9]$/.test(key) ? spells[Number(key) - 1] : undefined;
    const run = shortcutFor(key, slot);
    // Only a shortcut cuts an animation short: Enter on the board bubbles here
    // right after starting one.
    if (!run) return;
    event.preventDefault();
    playback.finish();
    run();
  };

  const shortcutFor = (key: string, slot: SpellStatus | undefined): (() => void) | null => {
    if (key === 'v') return toggleTactical;
    if (key === 'escape') return () => choose({ kind: 'look' });
    if (key === 'm') return () => choose({ kind: 'stride' });
    if (key === 's') return () => choose({ kind: 'strike' });
    if (key === 'i') return () => choose({ kind: 'interact' });
    if (key === 't') return steady;
    if (key === 'e') return endTurn;
    if (slot && slot.unavailable === null) return () => choose({ kind: 'cast', slot: slot.slot });
    return null;
  };

  const highlights: Highlight[] = [
    ...encounter.intents.flatMap((i) => i.affected.map((at) => ({ at, tone: 'danger' as const }))),
    ...(routes ? [...routes.values()].map((path) => ({ at: path[path.length - 1]!, tone: 'reach' as const })) : []),
    ...(mode.kind === 'strike' ? neighbours(battle, me).map((at) => ({ at, tone: 'reach' as const })) : []),
    ...(mode.kind === 'interact' ? encounter.fixtures.filter((f) => !f.used && adjacent(f, me)).map((f) => ({ at: { x: f.x, y: f.y }, tone: 'reach' as const })) : []),
    ...(castPreview?.ok ? castPreview.tiles.map((t) => ({ at: t.at, tone: t.certainty === 'conditional' ? ('conditional' as const) : ('certain' as const) })) : []),
  ];

  const inspected = unitAt(battle, cursor) ?? me;
  const strideRoute = routes?.get(`${cursor.x},${cursor.y}`);

  return (
    <section className={styles.battle} aria-labelledby="battle-title" onKeyDown={onShortcut}>
      <PageHeader
        eyebrow={eyebrow}
        title={encounter.name}
        titleId="battle-title"
        headingRef={heading}
        actions={
          <>
            <p className={styles.phase} aria-live="off">
              Round {battle.round} · {encounter.phase === 'player' ? 'Your turn' : encounter.phase === 'enemy' ? 'Enemy turn' : 'Over'}
            </p>
            {onLeave && (
              <button type="button" className={shell.button} onClick={onLeave}>
                Back to the Scriptorium
              </button>
            )}
          </>
        }
      >
        <p className={styles.objective}>{encounter.objective}</p>
        {battle.law && <p className={styles.law}>Regional Law · {describeLaw(battle.law)}</p>}
        {encounter.lesson && <p className={styles.lesson}>{encounter.lesson}</p>}
        {encounter.tide && encounter.tide.rows.length > 0 && (
          <p className={styles.tide}>
            The tide rises at the start of round {encounter.tide.nextRound}, flooding row {encounter.tide.rows[0]}.
          </p>
        )}
      </PageHeader>

      <div className={styles.layout}>
        <div className={styles.field}>
          <div className={styles.stage}>
            {banner && (
              <div key={banner.id} className={styles.banner} data-side={banner.side} aria-hidden="true" onAnimationEnd={() => setBanner(null)}>
                {banner.text}
              </div>
            )}
            <Board
              battle={battle}
              cursor={cursor}
              label={`Battle board. Cursor at (${cursor.x}, ${cursor.y}): ${describeTile(battle, cursor)}. Arrow keys move; Enter acts. Mode: ${mode.kind}.`}
              onHover={setCursor}
              onSelect={act}
              onKey={onBoardKey}
              highlights={highlights}
              forecasts={castPreview?.ok ? castPreview.units : []}
              active={mode.kind !== 'look' && myTurn}
              intents={encounter.intents}
              fixtures={encounter.fixtures}
              path={strideRoute ?? null}
              tactical={tactical}
              frame={tactical ? null : playback.frame}
            />
          </div>

          <div className={styles.viewBar} role="group" aria-label="View">
            <button type="button" aria-pressed={tactical} onClick={toggleTactical}>
              Tactical View <kbd>V</kbd>
            </button>
            {playback.playing && (
              <>
                <button type="button" onClick={playback.finish}>
                  Skip animation
                </button>
                <button type="button" aria-pressed={playback.fast} onClick={() => playback.setFast(!playback.fast)}>
                  Faster
                </button>
              </>
            )}
          </div>

          <TerrainLegend battle={battle} />

          <ActionBar
            me={me}
            mode={mode}
            spells={spells}
            myTurn={myTurn}
            onMode={choose}
            onSteady={steady}
            onEndTurn={endTurn}
            canInteract={encounter.fixtures.some((f) => !f.used && adjacent(f, me))}
          />

          <div className={styles.forecast} aria-live="polite">
            {mode.kind === 'cast' && castPreview && !castPreview.ok && (
              <p data-refused>
                Can't cast at ({cursor.x}, {cursor.y}): {reason(castPreview.reason)}.
              </p>
            )}
            {mode.kind === 'cast' && castPreview?.ok && (
              <>
                {castPreview.units.length === 0 && terrainChanges.length === 0 && <p>Hits no one, and changes nothing on the ground.</p>}
                {terrainChanges.map((line) => (
                  <p key={line}>{line}</p>
                ))}
                <ul>
                  {castPreview.units.map((u) => (
                    <li key={u.unit} data-friendly={u.friendly || undefined}>
                      {battle.units.find((x) => x.id === u.unit)?.name}
                      {u.friendly ? ' (your side)' : ''}: {u.damage} damage
                      {u.statuses.length > 0 && `, ${u.statuses.map((s) => STATUS_NAMES[s]).join(', ')}`}
                      {u.movedTo && `, pushed to (${u.movedTo.x}, ${u.movedTo.y})`}
                      {u.dies && ', destroyed'}
                    </li>
                  ))}
                </ul>
                {castPreview.paradox.chance > 0 && <p className={styles.paradox}>Paradox {Math.round(castPreview.paradox.chance * 100)}%</p>}
                {intentShifts.map(({ unit, line }) => (
                  <p key={unit} className={styles.shift}>
                    {line}
                  </p>
                ))}
              </>
            )}
            {question && (
              <div className={styles.question} role="group" aria-label="Playtest question">
                <p>Did {question} do what you expected?</p>
                {[true, false].map((yes) => (
                  <button
                    key={String(yes)}
                    type="button"
                    onClick={() => {
                      if (measured) measure({ kind: 'expected', run: measured, name: question, yes });
                      setQuestion(null);
                      announce('Thanks.');
                    }}
                  >
                    {yes ? 'Yes' : 'No'}
                  </button>
                ))}
              </div>
            )}
            {mode.kind === 'interact' && fixtureAtCursor && <p>{fixtureAtCursor.kind === 'lever' ? 'Close the sluice: drains the flooded channel.' : 'Tip the brazier: ignites the ink around it.'}</p>}
          </div>
        </div>

        <aside className={styles.side}>
          <section aria-labelledby="intents-title">
            <h2 id="intents-title" className={styles.panelTitle}>
              Enemy intents
            </h2>
            {encounter.intents.length === 0 ? (
              <p className={styles.quiet}>None.</p>
            ) : (
              <ol className={styles.intents}>
                {encounter.intents.map((i) => (
                  <li key={i.unit} data-kind={i.kind}>
                    <span className={styles.order}>{i.order}</span> {i.description}
                    {i.estimatedDamage > 0 && <span className={styles.damage}> {i.estimatedDamage} dmg</span>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {hints.length > 0 && (
            <section aria-labelledby="hints-title" className={styles.hints}>
              <h2 id="hints-title" className={styles.panelTitle}>
                In the margin
              </h2>
              <ul>
                {hints.map((h) => (
                  <li key={h.id}>{h.text}</li>
                ))}
              </ul>
            </section>
          )}

          <Inspector unit={inspected} intent={encounter.intents.find((i) => i.unit === inspected.id)} isPlayer={inspected.id === me.id} />

          <section aria-labelledby="log-title">
            <h2 id="log-title" className={styles.panelTitle}>
              Log
            </h2>
            <ol className={styles.log} ref={logList}>
              {log.slice(-80).map((line) => (
                <li key={line.id} data-divider={line.text.startsWith('—') || undefined}>
                  {line.text}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>

      <dialog ref={dialog} className={styles.outcome} aria-labelledby="outcome-title">
        <h2 id="outcome-title">{encounter.outcome === 'victory' ? `${encounter.name} falls quiet` : (ending?.replace(/\.$/, '') ?? 'Defeat')}</h2>
        <p>
          {encounter.outcome === 'victory'
            ? `${ending ?? 'Victory.'} ${me.hp} of ${me.maxHp} HP left after ${battle.round} rounds.`
            : `Defeated in round ${battle.round}. ${onContinue ? 'The Post-Mortem shows what killed you.' : 'The log shows what hit you.'}`}
        </p>
        <div className={styles.outcomeActions}>
          {onContinue && (
            <button
              type="button"
              onClick={() => {
                dialog.current?.close();
                onContinue();
              }}
            >
              Continue
            </button>
          )}
          {begin && (
            <button type="button" onClick={restart}>
              Fight again
            </button>
          )}
          {onLeave && (
            <button
              type="button"
              onClick={() => {
                dialog.current?.close();
                onLeave();
              }}
            >
              Back to the Scriptorium
            </button>
          )}
        </div>
      </dialog>
    </section>
  );
}

function neighbours(battle: BattleState, me: Unit): Coord[] {
  const out: Coord[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const at = { x: me.x + dx, y: me.y + dy };
      if ((dx || dy) && at.x >= 0 && at.y >= 0 && at.x < battle.board.width && at.y < battle.board.height) out.push(at);
    }
  }
  return out;
}

interface ActionBarProps {
  readonly me: Unit;
  readonly mode: Mode;
  readonly spells: ReturnType<typeof spellStatuses>;
  readonly myTurn: boolean;
  readonly canInteract: boolean;
  readonly onMode: (mode: Mode) => void;
  readonly onSteady: () => void;
  readonly onEndTurn: () => void;
}

function ActionBar({ me, mode, spells, myTurn, canInteract, onMode, onSteady, onEndTurn }: ActionBarProps) {
  const noAp = me.ap < 1;
  return (
    <div className={styles.actions}>
      <p className={styles.resources}>
        <span>
          AP <strong>{me.ap}</strong>/{me.apMax}
        </span>
        <span>
          Mana <strong>{me.mana}</strong>/{me.manaMax}
        </span>
        <span>
          Flux <strong>{me.flux}</strong>/{me.composure}
        </span>
        <span>
          HP <strong>{me.hp}</strong>/{me.maxHp}
        </span>
      </p>
      <div className={styles.actionRow} role="toolbar" aria-label="Actions">
        <button type="button" aria-pressed={mode.kind === 'stride'} disabled={!myTurn || noAp} onClick={() => onMode(mode.kind === 'stride' ? { kind: 'look' } : { kind: 'stride' })}>
          Stride <kbd>M</kbd>
        </button>
        <button type="button" aria-pressed={mode.kind === 'strike'} disabled={!myTurn || noAp} onClick={() => onMode(mode.kind === 'strike' ? { kind: 'look' } : { kind: 'strike' })}>
          Strike <kbd>S</kbd>
        </button>
        <button type="button" disabled={!myTurn || noAp || me.flux === 0} onClick={onSteady}>
          Steady <kbd>T</kbd>
        </button>
        <button
          type="button"
          aria-pressed={mode.kind === 'interact'}
          disabled={!myTurn || noAp || !canInteract}
          onClick={() => onMode(mode.kind === 'interact' ? { kind: 'look' } : { kind: 'interact' })}
        >
          Interact <kbd>I</kbd>
        </button>
        <button type="button" className={styles.endTurn} disabled={!myTurn} onClick={onEndTurn}>
          End turn <kbd>E</kbd>
        </button>
      </div>
      <ul className={styles.spells} aria-label="Grimoire">
        {spells.map((spell, index) => {
          const pressed = mode.kind === 'cast' && mode.slot === spell.slot;
          return (
            <li key={spell.slot}>
              <button type="button" aria-pressed={pressed} disabled={spell.unavailable !== null} onClick={() => onMode(pressed ? { kind: 'look' } : { kind: 'cast', slot: spell.slot })}>
                <span className={styles.spellSigil}>
                  <Sigil spell={spell.incantation} size={30} />
                </span>
                <span className={styles.spellName}>
                  <kbd>{index + 1}</kbd> {spell.name}
                </span>
                <span className={styles.spellCost}>
                  {spell.price.ap} AP · {spell.price.mana} mana
                  {spell.paradox > 0 && <span className={styles.paradox}> · Paradox {Math.round(spell.paradox * 100)}%</span>}
                  {spell.unavailable && <span className={styles.unavailable}> · {reason(spell.unavailable)}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Inspector({ unit, intent, isPlayer }: { unit: Unit; intent: Intent | undefined; isPlayer: boolean }) {
  const statuses = Object.entries(unit.statuses);
  return (
    <section aria-labelledby="inspector-title" className={styles.inspector}>
      <h2 id="inspector-title" className={styles.panelTitle}>
        {unit.name}{' '}
        <span className={styles.coord}>
          ({unit.x}, {unit.y})
        </span>
      </h2>
      <p>
        HP {unit.hp}/{unit.maxHp}
        {isPlayer && ` · Flux ${unit.flux}/${unit.composure}`}
        {unit.facing && ' · Warded front: half damage from the side it faces'}
      </p>
      {statuses.length > 0 && (
        <p>{statuses.map(([id, s]) => `${STATUS_NAMES[id as keyof typeof STATUS_NAMES]}${s.stacks > 1 ? ` ×${s.stacks}` : ''}${s.remaining !== null ? ` (${s.remaining})` : ''}`).join(', ')}</p>
      )}
      {unit.redactions.length > 0 && <p className={styles.unavailable}>Redacted: {unit.redactions.map((r) => `${r.id} (${r.remaining})`).join(', ')}</p>}
      {intent && (
        <p className={styles.shift}>
          Intent {intent.order}: {intent.description}
        </p>
      )}
    </section>
  );
}
