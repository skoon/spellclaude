import { SLICE_SPELLS } from '@engine/api';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/features/app/App';
import { Battle } from '@/features/battle/Battle';

const board = () => screen.getByRole('application', { name: /Battle board/ });
const intents = () => within(screen.getByRole('region', { name: 'Enemy intents' })).getAllByRole('listitem');
const log = () => screen.getByRole('region', { name: 'Log' });
const toolbar = () => screen.getByRole('toolbar', { name: 'Actions' });
const grimoire = () => screen.getByRole('list', { name: 'Grimoire' });

function setup() {
  const user = userEvent.setup();
  const onLeave = vi.fn();
  render(<Battle grimoire={SLICE_SPELLS} onLeave={onLeave} />);
  board().focus();
  return { user, onLeave };
}

describe('Battle', () => {
  it('opens on Encounter 1 with every enemy intent revealed and numbered', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'The Reading Room Floods' })).toBeInTheDocument();
    expect(screen.getByText('Round 1 · Your turn')).toBeInTheDocument();
    expect(intents()).toHaveLength(7);
    expect(intents()[0]).toHaveTextContent(/^1 Tide Acolyte casts Flood at \(3,5\)\./);
    expect(toolbar().parentElement).toHaveTextContent('AP 3/3');
  });

  it('casts with the keyboard alone: pick a spell, aim, preview, Enter', async () => {
    const { user } = setup();
    await user.keyboard('1');
    expect(within(grimoire()).getByRole('button', { name: /Ember Bolt/ })).toHaveAttribute('aria-pressed', 'true');

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(board()).toHaveAccessibleName(/Cursor at \(3, 8\)/);
    expect(screen.getByText('Inkling: 7 damage, destroyed')).toBeInTheDocument();
    expect(screen.getByText("Inkling's intent would be cancelled.")).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(within(log()).getByText('Inkling is destroyed.')).toBeInTheDocument();
    expect(within(log()).getByText('Intent cancelled — Inkling is down.')).toBeInTheDocument();
    expect(intents()).toHaveLength(6);
    expect(toolbar().parentElement).toHaveTextContent('AP 2/3');
  });

  it('Stride shows where you can reach and moves you along the path', async () => {
    const { user } = setup();
    await user.keyboard('m');
    expect(within(toolbar()).getByRole('button', { name: /Stride/ })).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelectorAll('[data-tone="reach"]').length).toBeGreaterThan(10);

    await user.keyboard('{ArrowUp}{ArrowRight}{ArrowRight}{Enter}');
    expect(screen.getByRole('heading', { name: /Apostate \(5, 4\)/ })).toBeInTheDocument();
    expect(toolbar().parentElement).toHaveTextContent('AP 2/3');
  });

  it('explains why a spell is unavailable', async () => {
    const { user } = setup();
    await user.keyboard('4');
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{Enter}');
    const surge = within(grimoire()).getByRole('button', { name: /Brine Surge/ });
    expect(surge).toBeDisabled();
    expect(surge).toHaveTextContent('not enough AP');
    expect(within(grimoire()).getByRole('button', { name: /Leaping Storm Lance/ })).toHaveTextContent('on cooldown');
  });

  it('ends the turn: enemies act in order and reveal the next round', async () => {
    const { user } = setup();
    await user.keyboard('e');
    expect(screen.getByText('Round 2 · Your turn')).toBeInTheDocument();
    expect(within(log()).getByText('— Enemy turn —')).toBeInTheDocument();
    expect(within(log()).getByText(/Tide Acolyte casts Flood at \(3,5\)\./)).toBeInTheDocument();
    expect(intents().length).toBeGreaterThan(0);
  });

  it('shows the outcome in a dialog and can start over', async () => {
    const { user } = setup();
    for (let round = 0; round < 4 && !screen.queryByRole('dialog'); round++) await user.keyboard('e');
    const dialog = screen.getByRole('dialog', { name: 'The Apostate falls' });
    expect(dialog).toHaveTextContent(/Defeated in round \d/);

    await user.click(within(dialog).getByRole('button', { name: 'Fight again' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Round 1 · Your turn')).toBeInTheDocument();
  });

  it('leaves for the Scriptorium', async () => {
    const { user, onLeave } = setup();
    await user.click(screen.getByRole('button', { name: 'Back to the Scriptorium' }));
    expect(onLeave).toHaveBeenCalledOnce();
  });
});

describe('App', () => {
  it('takes the grimoire into battle and returns to the Scriptorium as it was left', async () => {
    const user = userEvent.setup();
    render(<App />);
    const name = screen.getByDisplayValue('Ember Bolt');
    await user.clear(name);
    await user.type(name, 'Kindling');

    await user.click(screen.getByRole('button', { name: 'Take this grimoire into the Reading Room' }));
    expect(screen.getByRole('heading', { name: 'The Reading Room Floods' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Write a spell' })).not.toBeInTheDocument();
    expect(within(grimoire()).getByRole('button', { name: /Kindling/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to the Scriptorium' }));
    expect(screen.queryByRole('heading', { name: 'The Reading Room Floods' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Write a spell' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Kindling')).toBeInTheDocument();
  });
});
