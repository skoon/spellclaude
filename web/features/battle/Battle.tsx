'use client';

import {
  STATUS_NAMES,
  beginReadingRoom,
  encounterCast,
  encounterEndTurn,
  encounterInteract,
  encounterSteady,
  encounterStride,
  encounterStrike,
  previewCast,
  reachable,
  spellStatuses,
  type BattleState,
  type Coord,
  type EncounterState,
  type EncounterStep,
  type Incantation,
  type Intent,
  type Unit,
} from '@engine/api';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Announcer, useAnnounce } from '../announcer';
import { Board, CELL, moveCursor, type Highlight } from '../board/Board';
import { narrate } from '@/lib/format';
import styles from './battle.module.css';

interface BattleProps {
  readonly grimoire: readonly Incantation[];
  readonly onLeave: () => void;
}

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

const REASONS: Readonly<Record<string, string>> = {
  not_your_turn: 'not your turn',
  not_enough_ap: 'not enough AP',
  not_enough_mana: 'not enough mana',
  on_cooldown: 'on cooldown',
  invalid_spell: 'unfinished',
  sealed: 'sealed',
  redacted: 'redacted',
  frozen: 'you are Frozen',
  dead: 'you have fallen',
};

const reason = (r: string): string => REASONS[r] ?? r.replaceAll('_', ' ');
const same = (a: Coord, b: Coord): boolean => a.x === b.x && a.y === b.y;
const adjacent = (a: Coord, b: Coord): boolean => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) === 1;
const unitAt = (battle: BattleState, c: Coord): Unit | undefined => battle.units.find((u) => u.alive && same(u, c));

let nextLine = 0;
const toLines = (state: EncounterState, events: EncounterStep['events']): LogLine[] =>
  events.map((e) => narrate(state.battle, e)).filter((t): t is string => t !== null).map((text) => ({ id: nextLine++, text }));

function Encounter({ grimoire, onLeave }: BattleProps) {
  const [step, setStep] = useState<EncounterStep>(() => beginReadingRoom(grimoire));
  const [log, setLog] = useState<LogLine[]>(() => toLines(step.state, step.events));
  const [mode, setMode] = useState<Mode>({ kind: 'look' });
  const encounter = step.state;
  const battle = encounter.battle;
  const me = battle.units.find((u) => u.id === encounter.player)!;
  const [cursor, setCursor] = useState<Coord>({ x: me.x, y: me.y });
  const announce = useAnnounce();
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const logList = useRef<HTMLOListElement>(null);

  useEffect(() => heading.current?.focus(), []);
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

  // What a cast here would do to the enemies' plans: redirected, cancelled or unchanged.
  const intentShifts = useMemo(() => {
    if (mode.kind !== 'cast' || !castPreview?.ok) return [];
    const after = encounterCast(encounter, mode.slot, cursor, { forceParadox: 'none' });
    if (after.rejection) return [];
    return encounter.intents.flatMap((before) => {
      const next = after.state.intents.find((i) => i.unit === before.unit);
      const name = battle.units.find((u) => u.id === before.unit)!.name;
      if (!next) return [`${name}'s intent would be cancelled.`];
      if (JSON.stringify(next.affected) !== JSON.stringify(before.affected) || next.kind !== before.kind) return [`${name}: ${next.description}`];
      return [];
    });
  }, [mode, castPreview, encounter, cursor, battle.units]);

  const apply = (next: EncounterStep, success: string) => {
    if (next.rejection) {
      announce(`Can't do that: ${reason(next.rejection)}.`);
      return;
    }
    setStep(next);
    setLog((lines) => [...lines, ...toLines(next.state, next.events)]);
    setMode({ kind: 'look' });
    announce(success);
  };

  const act = (target: Coord) => {
    setCursor(target);
    if (!myTurn) return;
    switch (mode.kind) {
      case 'look':
        return;
      case 'stride': {
        const path = routes?.get(`${target.x},${target.y}`);
        if (!path) return announce(`Can't reach (${target.x}, ${target.y}) this Stride.`);
        return apply(encounterStride(encounter, path), `Moved to (${target.x}, ${target.y}).`);
      }
      case 'cast': {
        const spell = spells.find((s) => s.slot === mode.slot)!;
        const next = encounterCast(encounter, mode.slot, target);
        const dealt = next.events.reduce((sum, e) => sum + (e.kind === 'damage' && e.unit !== me.id ? e.amount : 0), 0);
        return apply(next, `Cast ${spell.name} at (${target.x}, ${target.y}): ${dealt} damage dealt.`);
      }
      case 'strike':
        return apply(encounterStrike(encounter, target), `Struck at (${target.x}, ${target.y}).`);
      case 'interact': {
        const fixture = encounter.fixtures.find((f) => same(f, target));
        if (!fixture) return announce('Nothing to use there.');
        return apply(encounterInteract(encounter, fixture.id), `Used the ${fixture.label}.`);
      }
    }
  };

  const endTurn = () => {
    const next = encounterEndTurn(encounter);
    if (next.rejection) return announce(`Can't end the turn: ${reason(next.rejection)}.`);
    const hurt = next.events.reduce((sum, e) => sum + (e.kind === 'damage' && e.unit === me.id ? e.amount : 0), 0);
    apply(next, next.state.outcome ? '' : `Enemy turn over: you took ${hurt}. Round ${next.state.battle.round}, ${next.state.intents.length} intents revealed.`);
  };

  const steady = () => apply(encounterSteady(encounter), 'Steadied.');

  const restart = () => {
    dialog.current?.close();
    const fresh = beginReadingRoom(grimoire);
    setStep(fresh);
    setLog(toLines(fresh.state, fresh.events));
    setMode({ kind: 'look' });
    const player = fresh.state.battle.units.find((u) => u.id === fresh.state.player)!;
    setCursor({ x: player.x, y: player.y });
    announce('The Reading Room floods again.');
  };

  const choose = (next: Mode) => {
    setMode(next);
    const label = next.kind === 'cast' ? spells.find((s) => s.slot === next.slot)?.name : next.kind;
    announce(next.kind === 'look' ? 'Looking.' : `${label}: choose a tile.`);
  };

  const onBoardKey = (event: KeyboardEvent<SVGSVGElement>) => {
    const moved = moveCursor(event, cursor, battle);
    if (moved) {
      event.preventDefault();
      setCursor(moved);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      act(cursor);
    }
  };

  const onShortcut = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const slot = /^[1-9]$/.test(key) ? spells[Number(key) - 1] : undefined;
    if (key === 'escape') choose({ kind: 'look' });
    else if (key === 'm') choose({ kind: 'stride' });
    else if (key === 's') choose({ kind: 'strike' });
    else if (key === 'i') choose({ kind: 'interact' });
    else if (key === 't') steady();
    else if (key === 'e') endTurn();
    else if (slot && slot.unavailable === null) choose({ kind: 'cast', slot: slot.slot });
    else return;
    event.preventDefault();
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
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Drowned Archive · Skirmish</p>
          <h1 id="battle-title" className={styles.title} ref={heading} tabIndex={-1}>
            {encounter.name}
          </h1>
          <p className={styles.objective}>{encounter.objective}</p>
        </div>
        <p className={styles.phase} aria-live="off">
          Round {battle.round} · {encounter.phase === 'player' ? 'Your turn' : encounter.phase === 'enemy' ? 'Enemy turn' : 'Over'}
        </p>
        <button type="button" className={styles.leave} onClick={onLeave}>
          Back to the Scriptorium
        </button>
      </header>

      <div className={styles.layout}>
        <div className={styles.field}>
          <Board
            battle={battle}
            cursor={cursor}
            label={`Battle board. Cursor at (${cursor.x}, ${cursor.y}). Arrow keys move; Enter acts. Mode: ${mode.kind}.`}
            onHover={setCursor}
            onSelect={act}
            onKey={onBoardKey}
            highlights={highlights}
            forecasts={castPreview?.ok ? castPreview.units : []}
            active={mode.kind !== 'look' && myTurn}
          >
            <IntentMarks battle={battle} intents={encounter.intents} />
            {encounter.fixtures.map((f) => (
              <text key={f.id} x={f.x * CELL + CELL / 2} y={f.y * CELL + CELL / 2 + 6} textAnchor="middle" fontSize="16" fontFamily="var(--display)" fill="var(--amber)" opacity={f.used ? 0.35 : 1} pointerEvents="none">
                {f.kind === 'lever' ? '⅄' : '♨'}
                <title>{`${f.label}${f.used ? ' (used)' : ''}`}</title>
              </text>
            ))}
            {strideRoute && (
              <polyline
                points={[me, ...strideRoute].map((c) => `${c.x * CELL + CELL / 2},${c.y * CELL + CELL / 2}`).join(' ')}
                fill="none"
                stroke="var(--ok)"
                strokeWidth={3}
                strokeDasharray="1 5"
                strokeLinecap="round"
                pointerEvents="none"
              />
            )}
          </Board>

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
            {mode.kind === 'cast' && castPreview && !castPreview.ok && <p data-refused>Can't cast at ({cursor.x}, {cursor.y}): {reason(castPreview.reason)}.</p>}
            {mode.kind === 'cast' && castPreview?.ok && (
              <>
                {castPreview.units.length === 0 && <p>Hits no one.</p>}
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
                {intentShifts.map((line) => (
                  <p key={line} className={styles.shift}>
                    {line}
                  </p>
                ))}
              </>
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
        <h2 id="outcome-title">{encounter.outcome === 'victory' ? 'The Reading Room is quiet' : 'The Apostate falls'}</h2>
        <p>{encounter.outcome === 'victory' ? `Every enemy routed in ${battle.round} rounds, with ${me.hp} of ${me.maxHp} HP left.` : `Defeated in round ${battle.round}. The log shows what hit you.`}</p>
        <div className={styles.outcomeActions}>
          <button type="button" onClick={restart}>
            Fight again
          </button>
          <button
            type="button"
            onClick={() => {
              dialog.current?.close();
              onLeave();
            }}
          >
            Back to the Scriptorium
          </button>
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

/** Numbered badges on each enemy, with an approach line and a channel or lock-on mark. */
function IntentMarks({ battle, intents }: { battle: BattleState; intents: readonly Intent[] }) {
  return (
    <g pointerEvents="none" aria-hidden="true">
      {intents.map((intent) => {
        const unit = battle.units.find((u) => u.id === intent.unit)!;
        const from = { x: unit.x * CELL + CELL / 2, y: unit.y * CELL + CELL / 2 };
        const mark = intent.kind === 'channel' || intent.kind === 'redact' ? (intent.channelStarted ? '⧗!' : '⧗') : intent.kind === 'lock_on' ? '⌖' : '';
        return (
          <g key={intent.unit}>
            {intent.moveTo && (
              <line x1={from.x} y1={from.y} x2={intent.moveTo.x * CELL + CELL / 2} y2={intent.moveTo.y * CELL + CELL / 2} stroke="var(--rubric)" strokeWidth={2} strokeDasharray="3 4" opacity={0.7} />
            )}
            <circle cx={unit.x * CELL + 9} cy={unit.y * CELL + 9} r={8} fill="var(--rubric)" />
            <text x={unit.x * CELL + 9} y={unit.y * CELL + 12.5} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--surface)" fontFamily="var(--sans)">
              {intent.order}
            </text>
            {mark && (
              <text x={unit.x * CELL + CELL - 4} y={unit.y * CELL + 12} textAnchor="end" fontSize="11" fill="var(--rubric)">
                {mark}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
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
        <button type="button" aria-pressed={mode.kind === 'interact'} disabled={!myTurn || noAp || !canInteract} onClick={() => onMode(mode.kind === 'interact' ? { kind: 'look' } : { kind: 'interact' })}>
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
              <button
                type="button"
                aria-pressed={pressed}
                disabled={spell.unavailable !== null}
                onClick={() => onMode(pressed ? { kind: 'look' } : { kind: 'cast', slot: spell.slot })}
              >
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
        {unit.name} <span className={styles.coord}>({unit.x}, {unit.y})</span>
      </h2>
      <p>
        HP {unit.hp}/{unit.maxHp}
        {isPlayer && ` · Flux ${unit.flux}/${unit.composure}`}
        {unit.facing && ' · Warded front: half damage from the side it faces'}
      </p>
      {statuses.length > 0 && (
        <p>
          {statuses
            .map(([id, s]) => `${STATUS_NAMES[id as keyof typeof STATUS_NAMES]}${s.stacks > 1 ? ` ×${s.stacks}` : ''}${s.remaining !== null ? ` (${s.remaining})` : ''}`)
            .join(', ')}
        </p>
      )}
      {unit.redactions.length > 0 && <p className={styles.unavailable}>Redacted: {unit.redactions.map((r) => `${r.id} (${r.remaining})`).join(', ')}</p>}
      {intent && <p className={styles.shift}>Intent {intent.order}: {intent.description}</p>}
    </section>
  );
}
