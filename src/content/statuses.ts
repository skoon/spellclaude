import { TUNING } from './tuning';
import { dealDamage } from '../execution/damage';
import { scaled, type DamagePacket } from '../sim/damagePacket';
import { consumeStatus } from '../status/apply';
import type { StatusDefinition } from '../status/definition';
import { StatusRegistry } from '../status/registry';

/**
 * Status content.
 *
 * Every entry here is pure data plus hooks — the combat pipeline has no
 * knowledge of any specific status. Adding "Petrified" is a new object in this
 * array, not a change to the engine.
 */
const STATUSES: readonly StatusDefinition[] = [
  {
    id: 'burning',
    name: 'Burning',
    stacking: 'stack',
    maxStacks: 5,
    tags: ['damage_over_time', 'heat'],
    onTurnStart(ctx, self, entity) {
      // Standing in water puts you out before it can tick.
      const position = ctx.world.positionOf(entity);
      if (position && ctx.grid.surfaceAt(position)?.kind === 'water') {
        consumeStatus(ctx, entity, 'burning', 'doused');
        return;
      }
      const damage = TUNING.statuses.burningDamagePerStack * self.stacks;
      ctx.emit({ kind: 'status.tick', entity, status: 'burning', damage });
      dealDamage(ctx, self.source, entity, damage, 'pyro', ['status', 'burning']);
    },
  },
  {
    id: 'chilled',
    name: 'Chilled',
    stacking: 'stack',
    maxStacks: 3,
    tags: ['cold', 'slow'],
    apPenalty: TUNING.statuses.chilledApPenalty,
  },
  {
    id: 'frozen',
    name: 'Frozen',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['cold', 'control'],
    preventsAction: true,
    onIncomingDamage(_ctx, _self, _entity, packet): DamagePacket {
      // Ice is rigid: it soaks everything except the force that shatters it,
      // which `combos.ts` has already amplified by the time we get here.
      if (packet.element === 'kinetic') return packet;
      return scaled(packet, 0.75, 'frozen_shell');
    },
  },
  {
    id: 'wet',
    name: 'Wet',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['liquid'],
  },
  {
    id: 'oiled',
    name: 'Oiled',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['liquid', 'flammable'],
  },
  {
    id: 'shocked',
    name: 'Shocked',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['electric', 'slow'],
    apPenalty: TUNING.statuses.shockedApPenalty,
  },
  {
    id: 'stunned',
    name: 'Stunned',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['control'],
    preventsAction: true,
  },
  {
    id: 'poisoned',
    name: 'Poisoned',
    stacking: 'stack',
    maxStacks: 5,
    tags: ['damage_over_time', 'corrosive'],
    onTurnEnd(ctx, self, entity) {
      const damage = TUNING.statuses.poisonedDamagePerStack * self.stacks;
      ctx.emit({ kind: 'status.tick', entity, status: 'poisoned', damage });
      dealDamage(ctx, self.source, entity, damage, 'toxic', ['status', 'poisoned']);
    },
  },
  {
    id: 'corroded',
    name: 'Corroded',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['corrosive', 'debuff'],
    onIncomingDamage(_ctx, _self, _entity, packet): DamagePacket {
      // Rather than mutating the armor stat (and having to restore it),
      // corrosion simply makes armor stop applying while it lasts.
      return { ...packet, ignoresArmor: true, tags: [...packet.tags, 'corroded'] };
    },
  },
  {
    id: 'void_marked',
    name: 'Void-Marked',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['arcane', 'mark'],
  },
  {
    id: 'blinded',
    name: 'Blinded',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['light', 'debuff'],
  },
  {
    id: 'warded',
    name: 'Warded',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['buff', 'protection'],
    onIncomingDamage(_ctx, _self, _entity, packet): DamagePacket {
      return scaled(packet, 0.5, 'warded');
    },
  },
  {
    id: 'rooted',
    name: 'Rooted',
    stacking: 'refresh',
    maxStacks: 1,
    tags: ['control', 'movement'],
  },
];

export function createStatusRegistry(): StatusRegistry {
  return new StatusRegistry(STATUSES);
}

export const statusDefinitions = STATUSES;
