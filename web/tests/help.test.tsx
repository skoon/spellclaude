import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Help } from '@/features/help/Help';

describe('Help', () => {
  it('opens from its button or ?, closes with ? again, and stays shut while typing', async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="Spell name" />
        <Help />
      </>,
    );
    const sheet = screen.getByRole('dialog', { hidden: true });
    expect(sheet).not.toHaveAttribute('open');

    await user.click(screen.getByRole('button', { name: /help/i }));
    expect(sheet).toHaveAttribute('open');
    expect(screen.getByRole('heading', { name: 'Statuses' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /close/i }));
    expect(sheet).not.toHaveAttribute('open');

    await user.keyboard('?');
    expect(sheet).toHaveAttribute('open');
    await user.keyboard('?');
    expect(sheet).not.toHaveAttribute('open');

    await user.type(screen.getByLabelText('Spell name'), 'What?');
    expect(sheet).not.toHaveAttribute('open');
  });
});
