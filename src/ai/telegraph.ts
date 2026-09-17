import type { EntityId } from '../core/ids';
import type { Coord } from '../grid/coords';
import type { Telegraph } from '../entities/components';
import type { SimContext } from '../sim/context';
import { castAction, moveAction, waitAction } from '../combat/actions';
import { chooseAction, type AiDecision } from './utilityAi';

/**
 * Commit-then-execute intent.
 *
 * Enemies decide on round N and act on round N+1, and the decision is published
 * as data the player can read. This is the single most important design choice
 * in the combat layer: it converts every enemy turn from a surprise into a
 * puzzle, and it makes the AI testable — you can assert on what it *intends*
 * without running the consequences.
 */
export function publishTelegraph(ctx: SimContext, entity: EntityId): Telegraph | null {
  const intent = ctx.world.intents.get(entity);
  const origin = ctx.world.positionOf(entity);
  if (!intent || !origin) return null;

  const decision = chooseAction(ctx, entity);
  const telegraph = describeDecision(ctx, entity, origin, decision);
  intent.telegraph = telegraph;
  if (telegraph) ctx.emit({ kind: 'telegraph.published', entity, telegraph });
  return telegraph;
}

function describeDecision(
  ctx: SimContext,
  entity: EntityId,
  origin: Coord,
  decision: AiDecision,
): Telegraph {
  const round = ctx.round + 1;
  const who = ctx.world.labelOf(entity);
  const spellName = (id: Parameters<SimContext['spell']>[0]): string => ctx.spell(id)?.name ?? String(id);

  switch (decision.kind) {
    case 'cast':
      return {
        kind: 'spell',
        round,
        spell: decision.spell,
        origin,
        moveTo: null,
        target: decision.target,
        affectedTiles: decision.forecast.tiles,
        estimatedDamage: Math.round(decision.forecast.estimatedDamage),
        description: `${who} will cast ${spellName(decision.spell)} at (${decision.target.x},${decision.target.y})`,
      };

    case 'move_cast':
      return {
        kind: 'move_spell',
        round,
        spell: decision.spell,
        origin,
        moveTo: decision.to,
        target: decision.target,
        affectedTiles: decision.forecast.tiles,
        estimatedDamage: Math.round(decision.forecast.estimatedDamage),
        description: `${who} will advance to (${decision.to.x},${decision.to.y}) and cast ${spellName(decision.spell)} at (${decision.target.x},${decision.target.y})`,
      };

    case 'move':
      return {
        kind: 'move',
        round,
        spell: null,
        origin,
        moveTo: decision.to,
        target: decision.to,
        affectedTiles: [decision.to],
        estimatedDamage: 0,
        description: `${who} will move to (${decision.to.x},${decision.to.y})`,
      };

    case 'wait':
      return {
        kind: 'wait',
        round,
        spell: null,
        origin,
        moveTo: null,
        target: origin,
        affectedTiles: [],
        estimatedDamage: 0,
        description: `${who} will hold position`,
      };
  }
}

/**
 * Carry out a previously published telegraph.
 *
 * The world has moved on since it was chosen, so this is honest about failure:
 * if the player stepped out of the blast, the spell still fires at the
 * telegraphed tile and hits nothing, and if the destination tile is now taken,
 * the advance simply fails. Silently re-aiming would make the telegraph a lie,
 * and the telegraph is the contract the whole combat layer rests on.
 */
export function executeTelegraph(ctx: SimContext, entity: EntityId): boolean {
  const intent = ctx.world.intents.get(entity);
  const telegraph = intent?.telegraph ?? null;
  if (!intent || !telegraph) return false;
  if (telegraph.round > ctx.round) return false;

  ctx.emit({ kind: 'telegraph.executed', entity, telegraph });
  intent.telegraph = null;

  switch (telegraph.kind) {
    case 'spell':
      if (telegraph.spell === null) return false;
      return castAction(ctx, entity, telegraph.spell, telegraph.target).ok;

    case 'move_spell': {
      if (telegraph.moveTo) moveAction(ctx, entity, telegraph.moveTo);
      if (telegraph.spell === null) return false;
      // The cast is attempted from wherever the unit actually ended up.
      return castAction(ctx, entity, telegraph.spell, telegraph.target).ok;
    }

    case 'move':
      return telegraph.moveTo !== null && moveAction(ctx, entity, telegraph.moveTo).ok;

    case 'wait':
      waitAction(ctx, entity);
      return true;
  }
}
