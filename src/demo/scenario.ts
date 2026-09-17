import type { EntityId, SpellId } from '../core/ids';
import { chebyshev, type Coord } from '../grid/coords';
import { enemiesOf, nearestEntity } from '../entities/queries';
import type { SimContext } from '../sim/context';
import { castAction, moveAction, waitAction } from '../combat/actions';
import { validateCast } from '../execution/validation';
import {
  COLLAPSING_VOID_MINE,
  GLACIAL_RICOCHET,
  IGNITING_CHAIN_LIGHTNING,
  KINETIC_SLUG,
  TIDAL_BURST,
} from '../content/spells.demo';

export interface ScriptedTurn {
  readonly note: string;
  readonly act: (ctx: SimContext, player: EntityId) => void;
}

function closestEnemy(ctx: SimContext, player: EntityId): { id: EntityId; at: Coord } | null {
  const origin = ctx.world.positionOf(player);
  if (!origin) return null;
  const id = nearestEntity(ctx.world, origin, enemiesOf(ctx.world, player));
  if (id === null) return null;
  const at = ctx.world.positionOf(id);
  return at ? { id, at } : null;
}

/** Cast at the nearest enemy, falling back to a step forward when it is out of reach. */
function strike(spell: SpellId): ScriptedTurn['act'] {
  return (ctx, player) => {
    const prey = closestEnemy(ctx, player);
    if (!prey) return waitAction(ctx, player);

    if (validateCast(ctx, player, spell, prey.at).ok) {
      castAction(ctx, player, spell, prey.at);
      return;
    }

    // Out of range or sightline: close the distance instead of no-opping.
    const origin = ctx.world.positionOf(player);
    if (!origin) return;
    const step: Coord = {
      x: origin.x + Math.sign(prey.at.x - origin.x),
      y: origin.y + Math.sign(prey.at.y - origin.y),
    };
    if (moveAction(ctx, player, step).ok && validateCast(ctx, player, spell, prey.at).ok) {
      castAction(ctx, player, spell, prey.at);
      return;
    }
    waitAction(ctx, player);
  };
}

/**
 * A scripted player, so the demo run is deterministic and exercises each system
 * in a readable order rather than flailing at random.
 */
export const DEMO_SCRIPT: readonly ScriptedTurn[] = [
  {
    note: 'Flood the ground under the nearest enemy — setup, not damage.',
    act: (ctx, player) => {
      const prey = closestEnemy(ctx, player);
      if (!prey) return waitAction(ctx, player);
      if (validateCast(ctx, player, TIDAL_BURST.id, prey.at).ok) {
        castAction(ctx, player, TIDAL_BURST.id, prey.at);
      } else {
        moveAction(ctx, player, { x: prey.at.x - 4, y: prey.at.y });
        castAction(ctx, player, TIDAL_BURST.id, prey.at);
      }
    },
  },
  {
    note: 'Chain lightning into standing water: conduction combo and longer arcs.',
    act: strike(IGNITING_CHAIN_LIGHTNING.id),
  },
  {
    note: 'Read the telegraphs and plant the void mine where they are walking to.',
    act: (ctx, player) => {
      const prey = closestEnemy(ctx, player);
      if (!prey) return waitAction(ctx, player);

      // A mine is a trap, so aim it at where the enemy has announced it is
      // going, not at where it currently stands. This is the payoff of
      // telegraphed intent being readable data.
      const announced = ctx.world.intents.get(prey.id)?.telegraph?.moveTo ?? null;
      const candidates: (Coord | null)[] = [announced, prey.at, ...ctx.grid.topology.disc(prey.at, 1)];
      for (const spot of candidates.filter((c): c is Coord => c !== null)) {
        if (validateCast(ctx, player, COLLAPSING_VOID_MINE.id, spot).ok) {
          castAction(ctx, player, COLLAPSING_VOID_MINE.id, spot);
          return;
        }
      }
      strike(KINETIC_SLUG.id)(ctx, player);
    },
  },
  {
    note: 'Bouncing frost shard — ricochets, then bursts into a frost nova on expiry.',
    act: strike(GLACIAL_RICOCHET.id),
  },
  {
    note: 'Kinetic slug — shatters anything the frost left frozen.',
    act: strike(KINETIC_SLUG.id),
  },
  { note: 'Keep up the kinetic pressure.', act: strike(KINETIC_SLUG.id) },
  { note: 'Keep up the kinetic pressure.', act: strike(KINETIC_SLUG.id) },
  { note: 'Keep up the kinetic pressure.', act: strike(KINETIC_SLUG.id) },
];

export function distanceToNearestEnemy(ctx: SimContext, player: EntityId): number {
  const prey = closestEnemy(ctx, player);
  const origin = ctx.world.positionOf(player);
  return prey && origin ? chebyshev(origin, prey.at) : Number.POSITIVE_INFINITY;
}
