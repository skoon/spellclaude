import { SLICE_SPELLS, beginReadingRoom } from '@engine/api';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Board } from '@/features/board/Board';
import { recordingOf } from './canvas';

type Props = ComponentProps<typeof Board>;

function setup(overrides: Partial<Props> = {}) {
  const state = beginReadingRoom(SLICE_SPELLS).state;
  const handlers = { onHover: vi.fn(), onSelect: vi.fn(), onKey: vi.fn() };
  const props: Props = { battle: state.battle, cursor: { x: 3, y: 5 }, label: 'Test board', ...handlers, ...overrides };
  const view = render(<Board {...props} />);
  const board = screen.getByRole('application', { name: 'Test board' });
  const canvas = board.querySelector('canvas')!;
  const cell = (x: number, y: number) => board.querySelector(`[data-x="${x}"][data-y="${y}"]`)!;
  const drawn = () => recordingOf(canvas).calls;
  const rerender = (next: Partial<Props>) => view.rerender(<Board {...props} {...next} />);
  return { state, handlers, board, canvas, cell, drawn, rerender };
}

describe('Board', () => {
  it('is one focusable application named by its label, with the picture hidden from assistive tech', () => {
    const { board, canvas } = setup();
    expect(board).toHaveAttribute('tabindex', '0');
    expect(canvas).toHaveAttribute('aria-hidden', 'true');
    expect(canvas.nextElementSibling).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the board’s proportions at any width', () => {
    const { board, state } = setup();
    expect(board.style.aspectRatio).toBe(`${state.battle.board.width} / ${state.battle.board.height}`);
  });

  it('mirrors every tile with a cell that carries its highlight', () => {
    const { board, cell, state } = setup({ highlights: [{ at: { x: 2, y: 3 }, tone: 'danger' }, { at: { x: 4, y: 4 }, tone: 'certain' }] });
    expect(board.querySelectorAll('[data-x]')).toHaveLength(state.battle.board.width * state.battle.board.height);
    expect(cell(2, 3)).toHaveAttribute('data-tone', 'danger');
    expect(cell(4, 4)).toHaveAttribute('data-tone', 'certain');
    expect(cell(0, 0)).not.toHaveAttribute('data-tone');
  });

  it('takes the pointer through its cells and the keyboard on the board', () => {
    const { board, cell, handlers } = setup();
    fireEvent.mouseEnter(cell(6, 2));
    expect(handlers.onHover).toHaveBeenCalledWith({ x: 6, y: 2 });
    fireEvent.click(cell(6, 2));
    expect(handlers.onSelect).toHaveBeenCalledWith({ x: 6, y: 2 });
    fireEvent.keyDown(board, { key: 'ArrowUp' });
    expect(handlers.onKey).toHaveBeenCalledWith(expect.objectContaining({ key: 'ArrowUp' }));
  });

  it('shows whether clicking does something', () => {
    const { board, rerender } = setup({ active: false });
    expect(board).not.toHaveAttribute('data-active');
    rerender({ active: true });
    expect(board).toHaveAttribute('data-active');
  });

  it('sizes the canvas to its measured width and draws the scene', () => {
    const { canvas, drawn, state } = setup();
    const { width, height } = state.battle.board;
    expect(canvas.width).toBe(480);
    expect(canvas.height).toBe(Math.round((480 / width) * height));
    expect(drawn().some((c) => c.name === 'setTransform')).toBe(true);
    expect(drawn().filter((c) => c.name === 'clearRect')).toHaveLength(1);
  });

  it('redraws when the view changes or an animation frame arrives', () => {
    const { drawn, rerender } = setup();
    expect(drawn().some((c) => c.name === 'fillText' && c.args[0] === '@')).toBe(false);

    rerender({ tactical: true });
    expect(drawn().filter((c) => c.name === 'clearRect')).toHaveLength(2);
    expect(drawn().some((c) => c.name === 'fillText' && c.args[0] === '@')).toBe(true);

    rerender({ tactical: true, frame: { positions: new Map(), ghosts: [], motion: false, hits: new Map(), shake: 0, marks: [{ kind: 'popup', at: { x: 3, y: 8 }, text: '−7', tone: 'damage', progress: 0 }] } });
    expect(drawn().some((c) => c.name === 'fillText' && c.args[0] === '−7')).toBe(true);
  });
});
