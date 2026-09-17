import { describe, expect, it } from 'vitest';
import { chebyshev } from '../src/grid/coords';
import { castSpell } from '../src/execution/pipeline';
import { installProximityTriggers, tickPendingEffects } from '../src/execution/pending';
import { createSurfaceAt } from '../src/execution/surfaceSystem';
import { moveEntityTo } from '../src/execution/movement';
import {
  COLLAPSING_VOID_MINE,
  DEMO_SPELLS,
  GLACIAL_RICOCHET,
  IGNITING_CHAIN_LIGHTNING,
} from '../src/content/spells.demo';
import { damageTaken, makeContext, paint, since, spawn } from './helpers';

/**
 * Integration tests for the three showcase spells.
 *
 * These are the proof that the crafting language actually composes: nothing in
 * `src/` special-cases any of these spells, so every behaviour asserted here
 * falls out of shape + essence + catalysts + infusions alone.
 */

describe('Glacial Ricochet — bouncing frozen shard that bursts into a frost nova', () => {
  it('ricochets off a wall instead of expiring on it', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 4, y: 4 }, { team: 'player', spells: [GLACIAL_RICOCHET.id] });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, GLACIAL_RICOCHET.id, { x: 8, y: 4 });

    const bounces = since(ctx, mark, 'vector.bounced');
    expect(bounces.length).toBeGreaterThan(0);
    expect(bounces.length).toBeLessThanOrEqual(2);
    // It reverses: the outgoing heading was +x, so a reflected one is -x.
    expect(bounces[0]!.direction.dx).toBe(-1);
  });

  it('detonates a frost nova where the shard finally dies, catching bystanders it never touched', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [GLACIAL_RICOCHET.id] });
    // Off the firing line, so any damage they take came from the nova.
    const bystanders = [
      spawn(ctx, { x: 2, y: 3 }),
      spawn(ctx, { x: 5, y: 3 }),
      spawn(ctx, { x: 8, y: 3 }),
    ];

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, GLACIAL_RICOCHET.id, { x: 8, y: 1 });

    const expiries = since(ctx, mark, 'trigger.fired').filter((e) => e.trigger === 'on_expire');
    expect(expiries).toHaveLength(1);
    const epicentre = expiries[0]!.at;

    // Radius 2: everyone inside it is hurt, everyone outside is untouched.
    let caught = 0;
    for (const bystander of bystanders) {
      const inBlast = chebyshev(epicentre, ctx.world.positionOf(bystander) ?? { x: -99, y: -99 }) <= 2;
      if (inBlast) caught += 1;
      expect(damageTaken(ctx, mark, bystander) > 0, `bystander ${bystander} inBlast=${inBlast}`).toBe(inBlast);
    }
    expect(caught).toBeGreaterThan(0);
  });

  it('chills what it hits, setting up a later shatter', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [GLACIAL_RICOCHET.id] });
    const victim = spawn(ctx, { x: 4, y: 4 });

    castSpell(ctx, caster, GLACIAL_RICOCHET.id, { x: 4, y: 4 });
    expect(ctx.world.hasStatus(victim, 'chilled') || ctx.world.hasStatus(victim, 'frozen')).toBe(true);
  });

  it('freezes a wet target on contact, via the flash-freeze combo', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [GLACIAL_RICOCHET.id] });
    const victim = spawn(ctx, { x: 4, y: 4 });
    // `createSurfaceAt` soaks whoever is standing there; a raw painted tile does not.
    createSurfaceAt(ctx, { x: 4, y: 4 }, 'water', 5, 10);
    expect(ctx.world.hasStatus(victim, 'wet')).toBe(true);

    castSpell(ctx, caster, GLACIAL_RICOCHET.id, { x: 4, y: 4 });
    expect(ctx.world.hasStatus(victim, 'frozen')).toBe(true);
    expect(ctx.grid.surfaceAt({ x: 4, y: 4 })?.kind).toBe('ice');
  });
});

describe('Igniting Chain Lightning — arcs between bodies and leaves them burning', () => {
  it('jumps from target to target and sets each one alight', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [IGNITING_CHAIN_LIGHTNING.id] });
    const a = spawn(ctx, { x: 4, y: 4 });
    const b = spawn(ctx, { x: 6, y: 4 });
    const c = spawn(ctx, { x: 7, y: 6 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, IGNITING_CHAIN_LIGHTNING.id, { x: 4, y: 4 });

    for (const victim of [a, b, c]) {
      expect(damageTaken(ctx, mark, victim), `victim ${victim}`).toBeGreaterThan(0);
      expect(ctx.world.hasStatus(victim, 'burning'), `victim ${victim}`).toBe(true);
    }
    expect(since(ctx, mark, 'chain.jumped')).toHaveLength(2);
  });

  it('weakens with each successive link', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [IGNITING_CHAIN_LIGHTNING.id] });
    const first = spawn(ctx, { x: 4, y: 4 });
    const second = spawn(ctx, { x: 6, y: 4 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, IGNITING_CHAIN_LIGHTNING.id, { x: 4, y: 4 });

    expect(damageTaken(ctx, mark, first)).toBeGreaterThan(damageTaken(ctx, mark, second));
  });

  it('pays out its conditional only when the victim is standing in water', () => {
    const run = (flooded: boolean) => {
      const ctx = makeContext({ spells: DEMO_SPELLS });
      const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [IGNITING_CHAIN_LIGHTNING.id] });
      const victim = spawn(ctx, { x: 4, y: 4 });
      if (flooded) paint(ctx, 'water', [{ x: 4, y: 4 }]);

      const mark = ctx.bus.mark();
      castSpell(ctx, caster, IGNITING_CHAIN_LIGHTNING.id, { x: 4, y: 4 });
      return {
        damage: damageTaken(ctx, mark, victim),
        met: since(ctx, mark, 'condition.evaluated').some((e) => e.result),
      };
    };

    const dry = run(false);
    const wet = run(true);
    expect(dry.met).toBe(false);
    expect(wet.met).toBe(true);
    expect(wet.damage).toBeGreaterThan(dry.damage);
  });

  it('conducts through the pool the victim is standing in', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 1, y: 6 }, { team: 'player', spells: [IGNITING_CHAIN_LIGHTNING.id] });
    const victim = spawn(ctx, { x: 4, y: 4 });
    paint(ctx, 'water', [
      { x: 4, y: 4 },
      { x: 5, y: 4 },
      { x: 6, y: 4 },
    ]);

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, IGNITING_CHAIN_LIGHTNING.id, { x: 4, y: 4 });

    const conduction = since(ctx, mark, 'conduction');
    expect(conduction.length).toBeGreaterThan(0);
    expect(conduction[0]!.tiles).toHaveLength(3);
    expect(damageTaken(ctx, mark, victim)).toBeGreaterThan(0);
  });
});

describe('Collapsing Void Mine — arms, drags everything in, then implodes', () => {
  it('arms for a later round instead of resolving immediately', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [COLLAPSING_VOID_MINE.id] });
    const victim = spawn(ctx, { x: 6, y: 4 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, COLLAPSING_VOID_MINE.id, { x: 6, y: 4 });

    const scheduled = since(ctx, mark, 'effect.scheduled');
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]!.round).toBe(ctx.round + 1);
    expect(damageTaken(ctx, mark, victim)).toBe(0);
    expect(ctx.pending).toHaveLength(1);
  });

  it('does not fire on the round it was planted', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [COLLAPSING_VOID_MINE.id] });
    castSpell(ctx, caster, COLLAPSING_VOID_MINE.id, { x: 6, y: 4 });

    const mark = ctx.bus.mark();
    tickPendingEffects(ctx);
    expect(since(ctx, mark, 'effect.triggered')).toHaveLength(0);
  });

  it('drags everything within its radius inward, then detonates', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [COLLAPSING_VOID_MINE.id] });
    const near = spawn(ctx, { x: 6, y: 6 });
    const far = spawn(ctx, { x: 7, y: 4 });
    castSpell(ctx, caster, COLLAPSING_VOID_MINE.id, { x: 4, y: 4 });

    ctx.round += 1;
    const mark = ctx.bus.mark();
    tickPendingEffects(ctx);
    const victim = near;

    expect(since(ctx, mark, 'effect.triggered')).toHaveLength(1);
    // The far target is dragged the full 2 tiles; the near one is clamped so it
    // stops beside the singularity rather than landing on top of it.
    expect(ctx.world.positionOf(far)).toEqual({ x: 5, y: 4 });
    expect(ctx.world.positionOf(near)).toEqual({ x: 5, y: 5 });
    expect(since(ctx, mark, 'entity.moved').some((e) => e.cause === 'pull')).toBe(true);
    expect(damageTaken(ctx, mark, victim)).toBeGreaterThan(0);
    expect(since(ctx, mark, 'trigger.fired').some((e) => e.trigger === 'on_expire')).toBe(true);
    expect(ctx.pending).toHaveLength(0);
  });

  it('detonates exactly once even though its own pull moves bodies across it', () => {
    // Regression: the gravity pull re-enters the proximity trigger from inside
    // the detonation, which used to re-detonate the same mine repeatedly.
    const ctx = makeContext({ spells: DEMO_SPELLS });
    installProximityTriggers(ctx);
    const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [COLLAPSING_VOID_MINE.id] });
    spawn(ctx, { x: 6, y: 6 });
    spawn(ctx, { x: 2, y: 4 });
    castSpell(ctx, caster, COLLAPSING_VOID_MINE.id, { x: 4, y: 4 });

    ctx.round += 1;
    const mark = ctx.bus.mark();
    tickPendingEffects(ctx);

    expect(since(ctx, mark, 'effect.triggered')).toHaveLength(1);
  });

  it('detonates on proximity once armed', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    installProximityTriggers(ctx);
    const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [COLLAPSING_VOID_MINE.id] });
    const walker = spawn(ctx, { x: 7, y: 4 });
    castSpell(ctx, caster, COLLAPSING_VOID_MINE.id, { x: 5, y: 4 });

    // Still arming: stepping next to it is safe this round.
    const safeMark = ctx.bus.mark();
    moveEntityTo(ctx, walker, { x: 6, y: 4 }, 'walk');
    expect(since(ctx, safeMark, 'effect.triggered')).toHaveLength(0);

    ctx.round += 1;
    const armedMark = ctx.bus.mark();
    moveEntityTo(ctx, walker, { x: 6, y: 5 }, 'walk');
    expect(since(ctx, armedMark, 'effect.triggered')).toHaveLength(1);
    expect(damageTaken(ctx, armedMark, walker)).toBeGreaterThan(0);
  });

  it('leaves a void rift behind where it collapsed', () => {
    const ctx = makeContext({ spells: DEMO_SPELLS });
    const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [COLLAPSING_VOID_MINE.id] });
    spawn(ctx, { x: 4, y: 4 });
    castSpell(ctx, caster, COLLAPSING_VOID_MINE.id, { x: 4, y: 4 });

    ctx.round += 1;
    tickPendingEffects(ctx);
    expect(ctx.grid.surfaceAt({ x: 4, y: 4 })?.kind).toBe('void_rift');
  });
});

describe('determinism', () => {
  it('produces an identical event stream for the same seed', () => {
    const run = () => {
      const ctx = makeContext({ spells: DEMO_SPELLS, seed: 'golden' });
      const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [GLACIAL_RICOCHET.id] });
      spawn(ctx, { x: 5, y: 4 });
      castSpell(ctx, caster, GLACIAL_RICOCHET.id, { x: 8, y: 4 });
      return ctx.bus.history().map((event) => JSON.stringify(event));
    };
    expect(run()).toEqual(run());
  });
});
