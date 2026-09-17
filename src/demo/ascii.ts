import type { EntityId } from '../core/ids';
import { coordKey, type Coord } from '../grid/coords';
import type { SimContext } from '../sim/context';
import type { GameEvent } from '../sim/events';
import type { SurfaceKind } from '../surfaces/surface';

const SURFACE_GLYPH: Readonly<Record<SurfaceKind, string>> = {
  water: '~',
  oil: '%',
  ice: '-',
  fire: '^',
  smoke: ':',
  steam: ';',
  toxic_cloud: '?',
  void_rift: '0',
};

export const LEGEND = [
  'terrain  . floor   # wall   , rubble   " foliage   x crate   O pit',
  'surface  ~ water   % oil    - ice      ^ fire      : smoke   ; steam   ? toxic   0 void rift',
  'units    @ player  c cultist  h hound  a adept',
  'overlay  ! telegraphed impact next round',
].join('\n');

export interface RenderOptions {
  /** Draw the tiles enemies have telegraphed for next round. */
  readonly showTelegraphs?: boolean;
}

/** Render the board, with entities over telegraphs over surfaces over terrain. */
export function renderBoard(ctx: SimContext, options: RenderOptions = {}): string {
  const telegraphed = new Set<string>();
  if (options.showTelegraphs !== false) {
    for (const [, intent] of ctx.world.intents) {
      const kind = intent.telegraph?.kind;
      if (kind !== 'spell' && kind !== 'move_spell') continue;
      for (const tile of intent.telegraph!.affectedTiles) telegraphed.add(coordKey(tile));
    }
  }

  const terrain = ctx.grid.toAscii();
  const rows: string[] = [];

  for (let y = 0; y < ctx.grid.height; y++) {
    let row = '';
    for (let x = 0; x < ctx.grid.width; x++) {
      const at: Coord = { x, y };
      const occupant = ctx.world.entityAt(at);
      if (occupant !== null) {
        row += ctx.world.names.get(occupant)?.glyph ?? '?';
        continue;
      }
      if (telegraphed.has(coordKey(at))) {
        row += '!';
        continue;
      }
      const surface = ctx.grid.surfaceAt(at);
      row += surface ? SURFACE_GLYPH[surface.kind] : terrain[y]![x]!;
    }
    rows.push(`${String(y).padStart(2, ' ')} ${row}`);
  }

  const header = `   ${Array.from({ length: ctx.grid.width }, (_, i) => i % 10).join('')}`;
  return [header, ...rows].join('\n');
}

/** One-line stat readout for a unit. */
export function renderUnit(ctx: SimContext, entity: EntityId): string {
  const name = ctx.world.labelOf(entity);
  const health = ctx.world.healths.get(entity);
  const resources = ctx.world.resources.get(entity);
  const position = ctx.world.positionOf(entity);
  const statuses = ctx.world.statusList(entity);

  const parts = [
    `${name.padEnd(15)}`,
    position ? `(${position.x},${position.y})` : '(gone)',
    health ? `hp ${health.current}/${health.max}` : '',
    resources ? `ap ${resources.ap}/${resources.apMax}` : '',
    resources ? `mana ${Math.round(resources.mana)}/${resources.manaMax}` : '',
    resources ? `heat ${Math.round(resources.heat * 10) / 10}/${resources.heatCapacity}` : '',
    statuses.length > 0 ? `[${statuses.map((s) => `${s.id}x${s.stacks}(${s.duration})`).join(' ')}]` : '',
  ];
  return parts.filter(Boolean).join('  ');
}

export function renderTelegraphs(ctx: SimContext): string[] {
  const lines: string[] = [];
  for (const entity of ctx.world.livingEntities()) {
    const telegraph = ctx.world.intents.get(entity)?.telegraph;
    if (telegraph) lines.push(`  ! ${telegraph.description}`);
  }
  return lines;
}

const at = (c: Coord): string => `(${c.x},${c.y})`;

/**
 * Turn the event stream into narration.
 *
 * The harness deliberately renders *only* from events — if something happened
 * in the simulation but is not visible here, that is a missing event, and the
 * missing event would be just as invisible to a real renderer.
 */
export function formatEvent(ctx: SimContext, event: GameEvent): string | null {
  const who = (id: EntityId): string => ctx.world.labelOf(id);

  switch (event.kind) {
    case 'cast.begun':
      return `${who(event.caster)} casts ${ctx.spell(event.spell)?.name ?? event.spell} at ${at(event.target)}`;
    case 'cast.rejected':
      return `${who(event.caster)} cannot cast ${event.spell}: ${event.reason}`;
    case 'resource.spent':
      return `  spends ${event.ap} AP, ${event.mana} mana`;
    case 'entropy.gained':
      return `  entropy +${event.amount} (heat ${event.heat}/${event.capacity})`;
    case 'entropy.backlash':
      return `  ** BACKLASH (${event.outcome}, severity ${event.severity}): ${event.detail}`;
    case 'vector.bounced':
      return `  vector ricochets at ${at(event.at)} (${event.remaining} bounces left)`;
    case 'vector.forked':
      return `  vector splits into ${event.into.length} at ${at(event.at)}`;
    case 'vector.expired':
      return `  vector dissipates at ${at(event.at)}`;
    case 'impact':
      return `  impact at ${at(event.at)}${event.target !== null ? ` on ${who(event.target)}` : ''}`;
    case 'chain.jumped':
      return `  arc leaps to ${who(event.target)} at ${at(event.to)} (link ${event.index})`;
    case 'damage.dealt':
      return `  ${who(event.target)} takes ${event.amount} ${event.element}${event.tags.length ? ` [${event.tags.join(',')}]` : ''}`;
    case 'entity.died':
      return `  ${who(event.entity)} is destroyed`;
    case 'status.applied':
      return `  ${who(event.entity)} is ${event.status} (${event.duration}r)`;
    case 'status.stacked':
      return `  ${who(event.entity)} ${event.status} -> ${event.stacks} stacks`;
    case 'status.consumed':
      return `  ${who(event.entity)} loses ${event.status} (${event.by})`;
    case 'status.tick':
      return `  ${who(event.entity)} suffers ${event.damage} from ${event.status}`;
    case 'combo.triggered':
      return `  >> COMBO ${event.name} on ${who(event.entity)}`;
    case 'surface.created':
      return `  ${event.surface} spreads over ${at(event.at)}`;
    case 'surface.reacted':
      return `  ${at(event.at)}: ${event.from} + ${event.element} -> ${event.to ?? 'nothing'}`;
    case 'surface.spread':
      return `  fire spreads ${at(event.from)} -> ${at(event.to)}`;
    case 'conduction':
      return `  charge floods ${event.tiles.length} tiles, catching ${event.affected.length} unit(s)`;
    case 'entity.knockback':
      return `  ${who(event.entity)} is hurled ${event.distance} to ${at(event.to)}`;
    case 'entity.collided':
      return `  ${who(event.entity)} slams into ${event.into === 'terrain' ? 'the wall' : who(event.into)} for ${event.impactDamage}`;
    case 'entity.moved': {
      if (event.cause === 'walk') return null;
      const verb = { knockback: 'is hurled', pull: 'is dragged', slide: 'slides', teleport: 'blinks' }[
        event.cause
      ];
      return `  ${who(event.entity)} ${verb} to ${at(event.to)}`;
    }
    case 'terrain.destroyed':
      return `  cover at ${at(event.at)} collapses into ${event.into}`;
    case 'effect.scheduled':
      return `  ${event.label} armed at ${at(event.at)}, primed for round ${event.round}`;
    case 'effect.triggered':
      return `  ${event.label} detonates at ${at(event.at)}`;
    case 'condition.evaluated':
      return `  condition [${event.predicate}] -> ${event.result ? 'MET' : 'not met'}`;
    case 'budget.exceeded':
      return `  !! simulation budget reached (${event.what}, limit ${event.limit}) — expansion truncated`;
    case 'telegraph.published':
      return `  ! ${event.telegraph.description}`;
    case 'telegraph.executed':
      return `${who(event.entity)} executes: ${event.telegraph.description}`;
    case 'battle.ended':
      return `\n=== BATTLE OVER — victor: ${event.victor} (round ${event.round}) ===`;
    case 'log':
      return event.text;
    default:
      return null;
  }
}

export function narrate(ctx: SimContext, events: readonly GameEvent[]): string[] {
  return events.map((event) => formatEvent(ctx, event)).filter((line): line is string => line !== null);
}
