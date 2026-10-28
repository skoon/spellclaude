import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Scriptorium } from '@/features/scriptorium/Scriptorium';

/** Activate a control the way a keyboard user does: focus it, press Enter. */
async function press(user: ReturnType<typeof userEvent.setup>, element: HTMLElement) {
  element.focus();
  await user.keyboard('{Enter}');
}

const satchel = () => screen.getByRole('region', { name: 'Glyph satchel' });
/** A description paragraph by its whole text, keyword buttons and all. */
const said = (pattern: RegExp) => (_: string, el: Element | null) => el?.tagName === 'P' && pattern.test(el.textContent ?? '');
const folio = () => screen.getByRole('region', { name: 'Folio' });
const announcer = () => screen.getByTestId('announcer');

async function pick(user: ReturnType<typeof userEvent.setup>, family: string, name: string) {
  await press(user, within(satchel()).getByRole('button', { name: family }));
  await press(user, within(satchel()).getByRole('button', { name: new RegExp(`^${name},`) }));
}

async function placeInto(user: ReturnType<typeof userEvent.setup>, slot: string, name: string) {
  const group = screen.getByRole('group', { name: slot });
  await press(user, within(group).getByRole('button', { name: new RegExp(`(Place|Replace with) ${name}`) }));
}

describe('Scriptorium', () => {
  it('opens on the first grimoire spell with its generated description and costs', () => {
    render(<Scriptorium />);
    expect(within(folio()).getByDisplayValue('Ember Bolt')).toBeInTheDocument();
    expect(within(folio()).getByText(said(/The first unit struck takes 7 fire damage and begins Burning/))).toBeInTheDocument();
    expect(within(folio()).getByText('Ready to prepare and cast.')).toBeInTheDocument();
  });

  it('builds Rime Shard of Splinters using only the keyboard', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);

    await press(user, screen.getByRole('button', { name: 'Templates…' }));
    await press(user, screen.getByRole('button', { name: /^Bolt/ }));
    expect(announcer()).toHaveTextContent(/Bolt template/);

    await pick(user, 'Sources', 'Frost');
    await placeInto(user, 'Source for the primary clause', 'Frost');

    await press(user, screen.getByRole('button', { name: /\+ Linked clause/ }));
    await pick(user, 'Forms', 'Zone');
    await placeInto(user, 'Form for the linked clause 1', 'Zone');
    await pick(user, 'Sources', 'Frost');
    await placeInto(user, 'Source for the linked clause 1', 'Frost');
    await pick(user, 'Inflections', 'Gentle');
    await placeInto(user, 'Inflections (0 of 3) for the linked clause 1', 'Gentle');
    await pick(user, 'Inflections', 'Imprint');
    await placeInto(user, 'Inflections (1 of 3) for the linked clause 1', 'Imprint');

    await press(user, screen.getByRole('button', { name: /\+ Linked clause/ }));
    await pick(user, 'Forms', 'Projectile');
    await placeInto(user, 'Form for the linked clause 2', 'Projectile');
    await pick(user, 'Sources', 'Frost');
    await placeInto(user, 'Source for the linked clause 2', 'Frost');
    await pick(user, 'Behaviors', 'Split');
    await placeInto(user, 'Behaviors (0 of 2) for the linked clause 2', 'Split');
    await pick(user, 'Behaviors', 'Pierce');
    await placeInto(user, 'Behaviors (1 of 2) for the linked clause 2', 'Pierce');

    const condition = screen.getByRole('group', { name: 'Condition for linked clause 2' });
    await user.selectOptions(within(condition).getByRole('combobox', { name: 'If' }), 'target_status');
    await user.selectOptions(within(condition).getByRole('combobox', { name: 'Status' }), 'frozen');
    await user.click(within(condition).getByRole('checkbox'));

    expect(within(folio()).getByPlaceholderText('Rime Shard of Splinters')).toBeInTheDocument();
    expect(within(folio()).getByText(said(/if the target was already Frozen \(consuming it\)/))).toBeInTheDocument();
    const costs = within(folio()).getByRole('group', { name: 'Cost' });
    expect(within(costs).getByText('8')).toBeInTheDocument();
    expect(within(costs).getByText('11')).toBeInTheDocument();
    expect(within(folio()).getByText('Paradox 10%')).toBeInTheDocument();
  }, 30_000);

  it('refuses an incompatible glyph and says why', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    await pick(user, 'Forms', 'Cone');
    await placeInto(user, 'Form for the primary clause', 'Cone');
    await pick(user, 'Behaviors', 'Bounce');

    const slot = screen.getByRole('group', { name: 'Behaviors (0 of 2) for the primary clause' });
    expect(within(slot).getByRole('note')).toHaveTextContent(/Bounce needs something that travels/);
    await press(user, within(slot).getByRole('button', { name: /Place Bounce/ }));
    expect(announcer()).toHaveTextContent(/Can't place Bounce/);
    expect(within(slot).queryByRole('button', { name: /^Bounce,/ })).not.toBeInTheDocument();
  });

  it('shows the cost of a glyph before it is placed', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    await pick(user, 'Behaviors', 'Split');
    const slot = screen.getByRole('group', { name: 'Behaviors (0 of 2) for the primary clause' });
    expect(within(slot).getByRole('note')).toHaveTextContent('+2 mana · +2 instability');
  });

  it('undoes an edit', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    await pick(user, 'Sources', 'Water');
    await placeInto(user, 'Source for the primary clause', 'Water');
    expect(within(folio()).getByText('Generated name: Brine Spout')).toBeInTheDocument();
    await press(user, screen.getByRole('button', { name: 'Undo' }));
    expect(within(folio()).getByDisplayValue('Ember Bolt')).toBeInTheDocument();
  });

  it('reorders linked clauses, which reorders the description', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    await press(user, screen.getByRole('button', { name: /Rime Shard of Splinters/ }));
    await press(user, screen.getByRole('button', { name: 'Move linked clause 2 earlier' }));
    const paragraphs = within(folio()).getAllByText(/^On impact/);
    expect(paragraphs[0]).toHaveTextContent(/already Frozen/);
    expect(announcer()).toHaveTextContent(/resolves before/);
  });

  it('marks a spell with sealed glyphs as legal but not castable', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    await pick(user, 'Sources', 'Gravity');
    await placeInto(user, 'Source for the primary clause', 'Gravity');
    expect(within(folio()).getByText('Legal, but sealed in this build.')).toBeInTheDocument();
  });

  it('puts an armed glyph back on Escape', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    await pick(user, 'Sources', 'Frost');
    expect(screen.getByText(/choose a highlighted slot/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText(/choose a highlighted slot/)).not.toBeInTheDocument();
    expect(announcer()).toHaveTextContent('Put the glyph back.');
  });
});

describe('Testing Arena', () => {
  it('previews the cast at the target, then casts it from the keyboard and steps through the resolution', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    const arena = screen.getByRole('region', { name: 'Testing Arena' });

    expect(within(arena).getByText(/Frozen dummy: 7 damage/)).toBeInTheDocument();

    const board = within(arena).getByRole('application');
    board.focus();
    await user.keyboard('{Enter}');

    expect(within(arena).getByText(/Frozen dummy takes 7 fire/)).toBeInTheDocument();
    expect(announcer()).toHaveTextContent(/Cast Ember Bolt at 5, 4: 7 damage/);

    const count = within(arena).getByText(/^\d+ \/ \d+$/);
    const [shown, total] = count.textContent!.split(' / ').map(Number);
    expect(shown).toBe(total);
    await press(user, within(arena).getByRole('button', { name: 'Previous step' }));
    expect(count).toHaveTextContent(`${total! - 1} / ${total}`);
  });

  it('moves the target with arrow keys and explains why a tile is illegal', async () => {
    const user = userEvent.setup();
    render(<Scriptorium />);
    const arena = screen.getByRole('region', { name: 'Testing Arena' });
    const board = within(arena).getByRole('application');
    board.focus();
    for (let i = 0; i < 3; i++) await user.keyboard('{ArrowLeft}');
    expect(board).toHaveAccessibleName(/Target \(2, 4\)/);
    expect(within(arena).getByText(/can't cast here — no direction/)).toBeInTheDocument();
  });
});
