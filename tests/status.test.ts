import { describe, expect, it } from 'vitest';
import { makePacket } from '../src/sim/damagePacket';
import {
  applyDamageHooks,
  applyStatus,
  consumeStatus,
  getStatus,
  isIncapacitated,
  removeStatus,
  runTurnEndStatuses,
  runTurnStartStatuses,
} from '../src/status/apply';
import { resolveElementalCombos } from '../src/status/combos';
import { applyDamage } from '../src/execution/damage';
import { TUNING } from '../src/content/tuning';
import { damageTaken, healthOf, makeContext, since, spawn } from './helpers';

describe('status stacking rules', () => {
  it('stacks burning and caps at maxStacks', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });

    for (let i = 0; i < 8; i++) applyStatus(ctx, target, 'burning', 3);
    expect(getStatus(ctx, target, 'burning')?.stacks).toBe(5);
  });

  it('refreshes rather than stacks for refresh-rule statuses', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });

    applyStatus(ctx, target, 'wet', 2);
    const mark = ctx.bus.mark();
    applyStatus(ctx, target, 'wet', 5);

    expect(getStatus(ctx, target, 'wet')?.stacks).toBe(1);
    expect(getStatus(ctx, target, 'wet')?.duration).toBe(5);
    expect(since(ctx, mark, 'status.refreshed')).toHaveLength(1);
  });

  it('never shortens an existing duration on refresh', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'wet', 9);
    applyStatus(ctx, target, 'wet', 2);
    expect(getStatus(ctx, target, 'wet')?.duration).toBe(9);
  });
});

describe('status ticking', () => {
  it('burns at turn start, scaled by stacks', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 }, { hp: 100 });
    applyStatus(ctx, target, 'burning', 3, { stacks: 2 });

    const mark = ctx.bus.mark();
    runTurnStartStatuses(ctx, target);
    expect(damageTaken(ctx, mark, target)).toBe(TUNING.statuses.burningDamagePerStack * 2);
  });

  it('poisons at turn end, not turn start', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'poisoned', 3);

    const startMark = ctx.bus.mark();
    runTurnStartStatuses(ctx, target);
    expect(damageTaken(ctx, startMark, target)).toBe(0);

    const endMark = ctx.bus.mark();
    runTurnEndStatuses(ctx, target);
    expect(damageTaken(ctx, endMark, target)).toBe(TUNING.statuses.poisonedDamagePerStack);
  });

  it('expires a status once its duration runs out', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'chilled', 2);

    runTurnEndStatuses(ctx, target);
    expect(ctx.world.hasStatus(target, 'chilled')).toBe(true);

    const mark = ctx.bus.mark();
    runTurnEndStatuses(ctx, target);
    expect(ctx.world.hasStatus(target, 'chilled')).toBe(false);
    expect(since(ctx, mark, 'status.expired')[0]?.status).toBe('chilled');
  });

  it('is doused by standing in water instead of burning', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'burning', 3);
    ctx.grid.setSurface({ x: 4, y: 4 }, { kind: 'water', amount: 5, duration: 5 });

    const mark = ctx.bus.mark();
    runTurnStartStatuses(ctx, target);
    expect(damageTaken(ctx, mark, target)).toBe(0);
    expect(ctx.world.hasStatus(target, 'burning')).toBe(false);
  });

  it('drains AP at turn start for slowing statuses', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 }, { ap: 4 });
    applyStatus(ctx, target, 'chilled', 3);

    runTurnStartStatuses(ctx, target);
    expect(ctx.world.resources.get(target)!.ap).toBe(4 - TUNING.statuses.chilledApPenalty);
  });
});

describe('status hooks', () => {
  it('halves incoming damage while warded', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'warded', 3);

    const packet = applyDamageHooks(ctx, target, makePacket(null, target, 20, 'pyro'));
    expect(packet.amount).toBe(10);
  });

  it('makes armor stop applying while corroded', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 }, { armor: 6 });

    const before = ctx.bus.mark();
    applyDamage(ctx, makePacket(null, target, 20, 'toxic'));
    expect(damageTaken(ctx, before, target)).toBe(14);

    applyStatus(ctx, target, 'corroded', 3);
    const after = ctx.bus.mark();
    applyDamage(ctx, makePacket(null, target, 20, 'toxic'));
    expect(damageTaken(ctx, after, target)).toBe(20);
  });

  it('stops a frozen unit acting at all', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    expect(isIncapacitated(ctx, target)).toBe(false);
    applyStatus(ctx, target, 'frozen', 2);
    expect(isIncapacitated(ctx, target)).toBe(true);
  });

  it('distinguishes consumption from expiry in the log', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });

    applyStatus(ctx, target, 'oiled', 3);
    const consumeMark = ctx.bus.mark();
    consumeStatus(ctx, target, 'oiled', 'ignition');
    expect(since(ctx, consumeMark, 'status.consumed')[0]?.by).toBe('ignition');

    applyStatus(ctx, target, 'oiled', 3);
    const removeMark = ctx.bus.mark();
    removeStatus(ctx, target, 'oiled');
    expect(since(ctx, removeMark, 'status.expired')).toHaveLength(1);
  });
});

describe('elemental combos', () => {
  it('shatters a frozen target struck by kinetic force', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'frozen', 2);

    const mark = ctx.bus.mark();
    const packet = resolveElementalCombos(ctx, makePacket(null, target, 10, 'kinetic'));

    expect(packet.amount).toBe(10 * TUNING.combos.shatterMultiplier);
    expect(packet.tags).toContain('shatter');
    expect(ctx.world.hasStatus(target, 'frozen')).toBe(false);
    expect(since(ctx, mark, 'combo.triggered')[0]?.name).toBe('shatter');
  });

  it('conducts through a wet target and leaves it shocked', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'wet', 3);

    const packet = resolveElementalCombos(ctx, makePacket(null, target, 10, 'voltage'));
    expect(packet.amount).toBe(10 * TUNING.combos.conductionMultiplier);
    expect(ctx.world.hasStatus(target, 'shocked')).toBe(true);
    // Wet persists: it is an ongoing vulnerability, not a one-shot payoff.
    expect(ctx.world.hasStatus(target, 'wet')).toBe(true);
  });

  it('ignites an oiled target and consumes the oil', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'oiled', 3);

    const packet = resolveElementalCombos(ctx, makePacket(null, target, 10, 'pyro'));
    expect(packet.amount).toBe(10 * TUNING.combos.ignitionMultiplier);
    expect(ctx.world.hasStatus(target, 'oiled')).toBe(false);
    expect(getStatus(ctx, target, 'burning')?.stacks).toBe(2);
  });

  it('dampens fire against a wet target and strips the water', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'wet', 3);

    const packet = resolveElementalCombos(ctx, makePacket(null, target, 10, 'pyro'));
    expect(packet.amount).toBeCloseTo(6);
    expect(ctx.world.hasStatus(target, 'wet')).toBe(false);
  });

  it('flash-freezes a wet target hit by cryo', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'wet', 3);

    resolveElementalCombos(ctx, makePacket(null, target, 10, 'cryo'));
    expect(ctx.world.hasStatus(target, 'frozen')).toBe(true);
    expect(ctx.world.hasStatus(target, 'wet')).toBe(false);
  });

  it('freezes once chilled has ramped to the threshold', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'chilled', 3, { stacks: TUNING.statuses.chilledToFrozen });

    resolveElementalCombos(ctx, makePacket(null, target, 5, 'cryo'));
    expect(ctx.world.hasStatus(target, 'frozen')).toBe(true);
  });

  it('extinguishes burning when hit by cryo', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    applyStatus(ctx, target, 'burning', 3);

    resolveElementalCombos(ctx, makePacket(null, target, 5, 'cryo'));
    expect(ctx.world.hasStatus(target, 'burning')).toBe(false);
  });

  it('is a no-op when no combo applies', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 });
    const packet = resolveElementalCombos(ctx, makePacket(null, target, 10, 'kinetic'));
    expect(packet.amount).toBe(10);
  });
});

describe('damage pipeline', () => {
  it('applies resistance before armor and floors at 1', () => {
    const ctx = makeContext();
    const target = ctx.world.spawn({
      label: 'Resistant',
      glyph: 'r',
      team: 'hostile',
      coord: { x: 4, y: 4 },
      health: { max: 100, armor: 5, resistances: { pyro: 0.5 } },
    });

    const mark = ctx.bus.mark();
    applyDamage(ctx, makePacket(null, target, 20, 'pyro'));
    // 20 * (1 - 0.5) = 10, minus 5 armor = 5.
    expect(damageTaken(ctx, mark, target)).toBe(5);

    const floorMark = ctx.bus.mark();
    applyDamage(ctx, makePacket(null, target, 2, 'pyro'));
    expect(damageTaken(ctx, floorMark, target)).toBe(1);
  });

  it('emits a death and frees the tile', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 }, { hp: 5 });

    const mark = ctx.bus.mark();
    applyDamage(ctx, makePacket(null, target, 50, 'kinetic'));

    expect(since(ctx, mark, 'entity.died')).toHaveLength(1);
    expect(ctx.world.isAlive(target)).toBe(false);
    expect(ctx.world.entityAt({ x: 4, y: 4 })).toBeNull();
    // The name survives so the log can still say who died.
    expect(ctx.world.labelOf(target)).toBe('Dummy');
  });

  it('does nothing to something already dead', () => {
    const ctx = makeContext();
    const target = spawn(ctx, { x: 4, y: 4 }, { hp: 1 });
    applyDamage(ctx, makePacket(null, target, 50, 'kinetic'));
    expect(applyDamage(ctx, makePacket(null, target, 50, 'kinetic'))).toBe(0);
    expect(healthOf(ctx, target)).toBe(0);
  });
});
