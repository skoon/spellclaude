import { tileAt } from '../tactics/board';
import type { Ctx } from '../tactics/context';
import { setGround } from '../tactics/terrain';
import type { EncounterState } from './types';

/**
 * The Warden's clock. When the round comes, the next row floods: every floor
 * tile at ground level becomes standing water. Raised tiles stay dry — that is
 * the point of them. Ice holds; everything else is washed over.
 */
export function raiseTide(ctx: Ctx, encounter: EncounterState): void {
  const tide = encounter.tide;
  if (!tide || tide.rows.length === 0 || ctx.state.round !== tide.nextRound) return;

  const [row, ...rest] = tide.rows as [number, ...number[]];
  const board = ctx.state.board;
  for (let x = 0; x < board.width; x++) {
    const at = { x, y: row };
    const tile = tileAt(board, at);
    if (!tile || tile.kind !== 'floor' || tile.elevation > 0 || tile.structure || tile.ground?.kind === 'ice') continue;
    setGround(ctx, at, 'puddle', null);
  }
  tide.rows = rest;
  tide.nextRound = ctx.state.round + tide.every;
  ctx.emit({ kind: 'tide.rose', row, nextRound: rest.length > 0 ? tide.nextRound : null });
}
