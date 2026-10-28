import { EMBER_BOLT, SLICE_SPELLS, beginReadingRoom, clause, encounterAct, newProfile } from '@engine/api';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Battle } from '@/features/battle/Battle';
import { Codex } from '@/features/expedition/Codex';
import { Scriptorium } from '@/features/scriptorium/Scriptorium';
import { TelemetryProvider } from '@/features/telemetry/Telemetry';
import { emptyTelemetry, hasAuthored, loadTelemetry, saveTelemetry, summarise, TELEMETRY_KEY, type Telemetry, type TelemetryRecord } from '@/lib/telemetry';

const at = '2026-09-24T00:00:00.000Z';

describe('telemetry measures', () => {
  it('summarises the five §9.1 measures against their targets', () => {
    const records: TelemetryRecord[] = [
      // Two runs reach their third fight; one had written its own spell by then.
      { kind: 'authored', at, run: 'a', fight: 1, authored: false },
      { kind: 'authored', at, run: 'a', fight: 3, authored: true },
      { kind: 'authored', at, run: 'b', fight: 3, authored: false },
      { kind: 'authored', at, run: 'c', fight: 1, authored: true },
      // Two wins: Ember Bolt in both, Brine Surge in one.
      { kind: 'cast', at, run: 'a', spell: 'ember', name: 'Ember Bolt' },
      { kind: 'cast', at, run: 'a', spell: 'brine', name: 'Brine Surge' },
      { kind: 'cast', at, run: 'b', spell: 'ember', name: 'Ember Bolt' },
      { kind: 'win', at, run: 'a' },
      { kind: 'win', at, run: 'b' },
      { kind: 'expected', at, run: 'a', name: 'Ember Bolt', yes: true },
      { kind: 'expected', at, run: 'a', name: 'Brine Surge', yes: true },
      { kind: 'expected', at, run: 'b', name: 'Ember Bolt', yes: false },
      { kind: 'turn', at, run: 'a', ms: 20_000 },
      { kind: 'turn', at, run: 'a', ms: 60_000 },
      { kind: 'turn', at, run: 'b', ms: 30_000 },
      { kind: 'learned', at, run: 'c', yes: true },
    ];
    const [authored, answers, predictable, brisk, useful] = summarise({ version: 1, records });
    expect(authored).toMatchObject({ value: '50%', met: false, samples: 2 });
    expect(answers).toMatchObject({ value: 'Ember Bolt in 100% of wins', met: false, samples: 2 });
    expect(predictable).toMatchObject({ value: '67%', met: false, samples: 3 });
    expect(brisk).toMatchObject({ value: '30 s', met: true, samples: 3 });
    expect(useful).toMatchObject({ value: '100%', met: true, samples: 1 });
    expect(summarise(emptyTelemetry()).every((m) => m.value === null && m.met === null)).toBe(true);
  });

  it('a spell from a starting kit is not authored; anything else written is', () => {
    expect(hasAuthored([EMBER_BOLT])).toBe(false);
    expect(hasAuthored([{ ...EMBER_BOLT, name: 'Renamed' }])).toBe(false);
    expect(hasAuthored([{ name: null, primary: clause('projectile', 'water'), links: [] }])).toBe(true);
  });

  it('reads back what it saved, and refuses damaged data with a reason instead of using it', () => {
    localStorage.clear();
    const telemetry: Telemetry = { version: 1, records: [{ kind: 'win', at, run: 'x' }] };
    expect(saveTelemetry(localStorage, telemetry)).toBeNull();
    expect(loadTelemetry(localStorage)).toEqual({ telemetry, problem: null });
    localStorage.setItem(TELEMETRY_KEY, '{broken');
    expect(loadTelemetry(localStorage).problem).toMatch(/damaged/);
  });
});

describe('measuring play', () => {
  beforeEach(() => localStorage.clear());

  it('asks whether a spell did what you expected after its first cast in a fight, and times each turn', async () => {
    const user = userEvent.setup();
    const record = vi.fn();
    render(
      <TelemetryProvider record={record}>
        <Battle start={beginReadingRoom(SLICE_SPELLS)} act={encounterAct} eyebrow="Test" measured="run-1" />
      </TelemetryProvider>,
    );
    screen.getByRole('application', { name: /Battle board/ }).focus();
    await user.keyboard('1{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'cast', run: 'run-1', name: 'Ember Bolt' }));
    const question = screen.getByRole('group', { name: 'Playtest question' });
    expect(question).toHaveTextContent('Did Ember Bolt do what you expected?');
    await user.click(within(question).getByRole('button', { name: 'Yes' }));
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'expected', name: 'Ember Bolt', yes: true }));
    expect(screen.queryByRole('group', { name: 'Playtest question' })).not.toBeInTheDocument();

    screen.getByRole('application', { name: /Battle board/ }).focus();
    await user.keyboard('e');
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'turn', run: 'run-1' }));
  });

  it('a fight that is not measured asks nothing', async () => {
    const user = userEvent.setup();
    render(<Battle start={beginReadingRoom(SLICE_SPELLS)} act={encounterAct} eyebrow="Practice" />);
    screen.getByRole('application', { name: /Battle board/ }).focus();
    await user.keyboard('1{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(screen.queryByRole('group', { name: 'Playtest question' })).not.toBeInTheDocument();
  });

  it('the Codex shows each measure against its target, and clears the data only when asked twice', async () => {
    const user = userEvent.setup();
    const clear = vi.fn();
    const telemetry: Telemetry = { version: 1, records: [{ kind: 'learned', at, run: 'a', yes: true }] };
    render(<Codex profile={newProfile()} telemetry={telemetry} telemetryProblem={null} onClearTelemetry={clear} onUnlock={() => undefined} onBack={() => undefined} />);
    const table = screen.getByRole('table');
    expect(within(table).getByRole('row', { name: /Is failure useful\?/ })).toHaveTextContent('100% · on target');
    expect(within(table).getByRole('row', { name: /Are turns brisk\?/ })).toHaveTextContent('No data yet');
    expect(screen.getByRole('button', { name: 'Save playtest data as JSON' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Clear playtest data…' }));
    expect(clear).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Clear it for good' }));
    expect(clear).toHaveBeenCalledOnce();
  });
});

describe('help in context', () => {
  it('failures in a fight leave a hint in the margin', async () => {
    const user = userEvent.setup();
    render(<Battle start={beginReadingRoom(SLICE_SPELLS)} act={encounterAct} eyebrow="Practice" />);
    screen.getByRole('application', { name: /Battle board/ }).focus();
    // Straight up from the Apostate: an empty stretch of floor, and a wall.
    await user.keyboard('1{ArrowUp}{ArrowUp}{Enter}');
    const margin = screen.getByRole('region', { name: 'In the margin' });
    expect(margin).toHaveTextContent('Your Ember Bolt touched nothing.');
  });

  it('keywords in a description open their definition, and Escape closes it', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    const folio = screen.getByRole('region', { name: 'Folio' });
    const word = within(folio).getByRole('button', { name: 'Burning' });
    await user.click(word);
    expect(word).toHaveAttribute('aria-expanded', 'true');
    expect(within(folio).getByRole('note')).toHaveTextContent('Takes 3 fire damage at the start of each of its turns.');
    await user.keyboard('{Escape}');
    expect(word).toHaveAttribute('aria-expanded', 'false');
  });

  it('the board names the terrain it shows, and reads out the tile under the cursor', async () => {
    const user = userEvent.setup();
    render(<Battle start={beginReadingRoom(SLICE_SPELLS)} act={encounterAct} eyebrow="Practice" />);
    const legend = screen.getByRole('list', { name: 'Terrain on the board' });
    expect(within(legend).getByText('puddles')).toBeInTheDocument();
    expect(within(legend).getByText('ink')).toBeInTheDocument();
    const board = screen.getByRole('application', { name: /Battle board/ });
    expect(board).toHaveAccessibleName(/Cursor at \(3, 5\): Apostate, 30 of 30 HP\./);
    board.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(board).toHaveAccessibleName(/Cursor at \(7, 5\): puddles\./);
    expect(screen.getByTestId('announcer')).toHaveTextContent('(7, 5): puddles.');
  });
});
