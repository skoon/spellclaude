'use client';

import {
  ARENA_CASTER_ID,
  ARENA_PRESETS,
  STATUS_NAMES,
  arenaCast,
  arenaNextRound,
  arenaReady,
  createArena,
  previewCast,
  withSpell,
  type ArenaCast,
  type ArenaPresetId,
  type BattleState,
  type CastPreview,
  type Coord,
  type Incantation,
  type ResolutionFrame,
} from '@engine/api';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useAnnounce } from '../announcer';
import { Board, moveCursor } from '../board/Board';
import { TerrainLegend } from '../board/patterns';
import { describeTile } from '@/lib/format';
import { narrate } from '@/lib/format';
import styles from './arena.module.css';

interface ArenaProps {
  readonly spell: Incantation;
  readonly castable: boolean;
  readonly spellName: string;
}

const STEP_LABELS: Readonly<Record<ResolutionFrame['step'], string>> = {
  setup: 'Begin',
  strike: 'Strike',
  afflict: 'Afflict',
  move: 'Move',
  shape: 'Shape',
  settle: 'Settle',
  echo: 'Echo',
};

export function TestingArena({ spell, castable, spellName }: ArenaProps) {
  const [preset, setPreset] = useState<ArenaPresetId>('frozen_target');
  const [battle, setBattle] = useState<BattleState>(() => createArena('frozen_target', spell));
  const [cursor, setCursor] = useState<Coord>(ARENA_PRESETS.find((p) => p.id === 'frozen_target')!.suggestedTarget);
  const [last, setLast] = useState<ArenaCast | null>(null);
  const [frame, setFrame] = useState(0);
  const announce = useAnnounce();

  // Editing the spell swaps it into the arena without resetting the board.
  useEffect(() => {
    setBattle((current) => withSpell(current, spell));
  }, [spell]);

  const preview: CastPreview | null = useMemo(
    () => (castable ? previewCast(arenaReady(battle), ARENA_CASTER_ID, 's0', cursor) : null),
    [battle, cursor, castable],
  );

  const reset = (id: ArenaPresetId) => {
    setPreset(id);
    setBattle(createArena(id, spell));
    setCursor(ARENA_PRESETS.find((p) => p.id === id)!.suggestedTarget);
    setLast(null);
    announce(`Arena reset: ${ARENA_PRESETS.find((p) => p.id === id)!.summary}`);
  };

  const cast = (target: Coord) => {
    if (!castable) return;
    const result = arenaCast(battle, target);
    setBattle(result.state);
    setLast(result);
    setFrame(result.steps.length - 1);
    const damage = result.events.filter((e) => e.kind === 'damage').reduce((sum, e) => sum + (e.kind === 'damage' ? e.amount : 0), 0);
    const rejected = result.events.find((e) => e.kind === 'cast.rejected');
    announce(rejected ? `Can't cast there: ${rejected.kind === 'cast.rejected' ? rejected.reason.replaceAll('_', ' ') : ''}.` : `Cast ${spellName} at ${target.x}, ${target.y}: ${damage} damage dealt in total.`);
  };

  const nextRound = () => {
    const result = arenaNextRound(battle);
    setBattle(result.state);
    setLast(result);
    setFrame(result.steps.length - 1);
    announce(`Round ${result.state.round} begins.`);
  };

  const onBoardKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moved = moveCursor(event, cursor, battle);
    if (moved) {
      event.preventDefault();
      setCursor(moved);
      announce(`(${moved.x}, ${moved.y}): ${describeTile(battle, moved)}.`);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      cast(cursor);
    }
  };

  const frames = last?.steps ?? [];
  const shownFrames = frames.slice(0, frame + 1);

  return (
    <section className={styles.arena} aria-labelledby="arena-title">
      <div className={styles.header}>
        <h2 id="arena-title" className={styles.title}>
          Testing Arena
        </h2>
        <label className={styles.field}>
          Preset
          <select id="arena-preset" value={preset} onChange={(e) => reset(e.target.value as ArenaPresetId)}>
            {ARENA_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => reset(preset)}>
          Reset board
        </button>
        <button type="button" onClick={nextRound}>
          Next round
        </button>
        <p className={styles.note}>Free to use. Mana, AP and cooldowns refill before every cast; Paradox never rolls here.</p>
      </div>

      <div className={styles.layout}>
        <div className={styles.boardWrap}>
          <Board
            battle={battle}
            cursor={cursor}
            label={`Arena board. Target (${cursor.x}, ${cursor.y}): ${describeTile(battle, cursor)}. Arrow keys move the target; Enter casts ${spellName}.`}
            onHover={setCursor}
            onSelect={cast}
            onKey={onBoardKey}
            highlights={preview?.ok ? preview.tiles.map((t) => ({ at: t.at, tone: t.certainty === 'conditional' ? 'conditional' : 'certain' })) : []}
            forecasts={preview?.ok ? preview.units : []}
            active={castable}
          />
          <TerrainLegend battle={battle} />
          <Forecast battle={battle} preview={preview} castable={castable} cursor={cursor} />
        </div>

        <div className={styles.log}>
          <div className={styles.logHeader}>
            <h3>Resolution</h3>
            {frames.length > 0 && (
              <div className={styles.stepper} role="group" aria-label="Step through the resolution">
                <button type="button" onClick={() => setFrame(0)} disabled={frame === 0}>
                  First
                </button>
                <button type="button" onClick={() => setFrame((f) => Math.max(0, f - 1))} disabled={frame === 0}>
                  Previous step
                </button>
                <span className={styles.stepCount} aria-live="polite">
                  {frame + 1} / {frames.length}
                </span>
                <button type="button" onClick={() => setFrame((f) => Math.min(frames.length - 1, f + 1))} disabled={frame >= frames.length - 1}>
                  Next step
                </button>
                <button type="button" onClick={() => setFrame(frames.length - 1)} disabled={frame >= frames.length - 1}>
                  Last
                </button>
              </div>
            )}
          </div>
          {frames.length === 0 ? (
            <p className={styles.note}>Hover or arrow-key to a tile to preview the cast; click or press Enter to cast.</p>
          ) : (
            <ol className={styles.frames}>
              {shownFrames.map((f, i) => {
                const lines = f.events.map((e) => narrate(battle, e)).filter((l): l is string => l !== null);
                // Quiet steps are kept for stepping through, but only shown while they're the current frame.
                if (lines.length === 0 && i !== frame) return null;
                return (
                  <li key={i} data-current={i === frame || undefined} data-generation={f.generation}>
                    <span className={styles.stepTag}>
                      {f.path.length === 0 ? 'Primary' : `Link ${f.path.map((n) => n + 1).join('.')}`} · {STEP_LABELS[f.step]}
                    </span>
                    {lines.length > 0 ? (
                      <ul>
                        {lines.map((line, j) => (
                          <li key={j}>{line}</li>
                        ))}
                      </ul>
                    ) : (
                      <span className={styles.quiet}>nothing happens</span>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}

function Forecast({ battle, preview, castable, cursor }: { battle: BattleState; preview: CastPreview | null; castable: boolean; cursor: Coord }) {
  if (!castable) return <p className={styles.forecast}>This spell can't be cast yet — the Folio lists what's missing or sealed.</p>;
  if (!preview) return null;
  if (!preview.ok) {
    return (
      <p className={styles.forecast} data-refused>
        ({cursor.x}, {cursor.y}): can't cast here — {preview.reason.replaceAll('_', ' ')}.
      </p>
    );
  }
  const name = (id: number) => battle.units.find((u) => u.id === id)?.name ?? `unit ${id}`;
  return (
    <div className={styles.forecast}>
      <p>
        <span className={styles.legendCertain}>Certain</span> <span className={styles.legendConditional}>Conditional</span>{' '}
        {preview.paradox.chance > 0 && <span className={styles.legendUncertain}>Paradox {Math.round(preview.paradox.chance * 100)}% in a real fight</span>}
      </p>
      {preview.units.length > 0 && (
        <ul>
          {preview.units.map((u) => (
            <li key={u.unit} data-friendly={u.friendly || undefined}>
              {name(u.unit)}
              {u.friendly ? ' (your side)' : ''}: {u.damage > 0 ? `${u.damage} damage` : 'no damage'}
              {u.statuses.length > 0 && `, ${u.statuses.map((s) => STATUS_NAMES[s]).join(', ')}`}
              {u.movedTo && `, pushed to (${u.movedTo.x}, ${u.movedTo.y})`}
              {u.dies && ', destroyed'}
            </li>
          ))}
        </ul>
      )}
      {preview.conditional.map((c, i) => (
        <p key={i} className={styles.conditionalNote}>
          {c.text}
        </p>
      ))}
    </div>
  );
}
