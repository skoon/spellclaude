import { describe, expect, it } from 'vitest';
import { spellId } from '../src/core/ids';
import type { SpellDefinition } from '../src/spells/nodes';
import { burst, damage } from '../src/spells/effects';
import { castSpell } from '../src/execution/pipeline';
import { validateCast } from '../src/execution/validation';
import { gainEntropy, ventHeat } from '../src/execution/entropy';
import { applyKnockback, pullToward, pushFrom } from '../src/execution/knockback';
import { applyStatus } from '../src/status/apply';
import { TUNING } from '../src/content/tuning';
import { damageTaken, makeContext, paint, since, spawn } from './helpers';

const BOLT: SpellDefinition = {
  id: spellId('test_bolt'),
  name: 'Test Bolt',
  description: 'plain projectile',
  shape: { kind: 'projectile' },
  element: { kind: 'kinetic', potency: 1 },
  modifiers: [],
  infusions: [],
  sockets: 4,
};

const SAFE_BOLT: SpellDefinition = {
  ...BOLT,
  id: spellId('test_safe_bolt'),
  name: 'Safe Bolt',
  infusions: [{ kind: 'safeguard', magnitude: 1 }],
};

const AURA: SpellDefinition = {
  id: spellId('test_aura'),
  name: 'Test Aura',
  description: 'self-centred burst',
  shape: { kind: 'self_aura', radius: 2 },
  element: { kind: 'radiant', potency: 1 },
  modifiers: [],
  infusions: [],
  sockets: 4,
};

const CHAIN: SpellDefinition = {
  id: spellId('test_chain'),
  name: 'Test Chain',
  description: 'entity-targeted arc',
  shape: { kind: 'chain_arc', chains: 3, chainRange: 3 },
  element: { kind: 'voltage', potency: 1 },
  modifiers: [],
  infusions: [],
  sockets: 4,
};

const ALL = [BOLT, SAFE_BOLT, AURA, CHAIN];

describe('cast validation', () => {
  it('accepts a legal cast', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id] });
    spawn(ctx, { x: 6, y: 4 });
    expect(validateCast(ctx, caster, BOLT.id, { x: 6, y: 4 }).ok).toBe(true);
  });

  it('rejects a spell the caster does not know', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [] });
    const result = validateCast(ctx, caster, BOLT.id, { x: 6, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('unknown_spell');
  });

  it('rejects a target beyond range', () => {
    const ctx = makeContext({
      map: Array.from({ length: 3 }, (_, y) => (y === 1 ? `#${'.'.repeat(20)}#` : '#'.repeat(22))),
      spells: ALL,
    });
    const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [BOLT.id] });
    const result = validateCast(ctx, caster, BOLT.id, { x: 20, y: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('out_of_range');
  });

  it('rejects a target with no sightline', () => {
    const ctx = makeContext({
      map: ['#######', '#..#..#', '#######'],
      spells: ALL,
    });
    const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [BOLT.id] });
    const result = validateCast(ctx, caster, BOLT.id, { x: 5, y: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('no_line_of_sight');
  });

  it('rejects any sighted cast while the caster is blinded', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id] });
    applyStatus(ctx, caster, 'blinded', 2);
    const result = validateCast(ctx, caster, BOLT.id, { x: 5, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('no_line_of_sight');
  });

  it('rejects casting while frozen', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id] });
    applyStatus(ctx, caster, 'frozen', 2);
    const result = validateCast(ctx, caster, BOLT.id, { x: 5, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('caster_incapacitated');
  });

  it('rejects an entity-targeted spell aimed at empty ground', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [CHAIN.id] });
    const result = validateCast(ctx, caster, CHAIN.id, { x: 5, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('illegal_target');
  });

  it('refuses to aim a Safeguarded spell at an ally', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [SAFE_BOLT.id] });
    spawn(ctx, { x: 5, y: 4 }, { team: 'player' });
    const result = validateCast(ctx, caster, SAFE_BOLT.id, { x: 5, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('friendly_fire_blocked');
  });

  it('rejects a cast the caster cannot pay for', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id], mana: 1 });
    const result = validateCast(ctx, caster, BOLT.id, { x: 5, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('not_enough_mana');
  });

  it('rejects a cast while the spell is on cooldown', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [CHAIN.id] });
    const victim = spawn(ctx, { x: 4, y: 4 });
    expect(castSpell(ctx, caster, CHAIN.id, { x: 4, y: 4 }).ok).toBe(true);
    void victim;

    const result = validateCast(ctx, caster, CHAIN.id, { x: 4, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('on_cooldown');
  });

  it('resolves a self-targeted spell at the caster regardless of the coordinate given', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 3, y: 3 }, { team: 'player', spells: [AURA.id] });
    const result = validateCast(ctx, caster, AURA.id, { x: 99, y: 99 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.targetCoord).toEqual({ x: 3, y: 3 });
  });
});

describe('resource commitment', () => {
  it('spends AP and mana up front', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id], mana: 100, ap: 5 });
    spawn(ctx, { x: 5, y: 4 });

    const before = { ...ctx.world.resources.get(caster)! };
    const result = castSpell(ctx, caster, BOLT.id, { x: 5, y: 4 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const after = ctx.world.resources.get(caster)!;
    expect(after.ap).toBe(before.ap - result.value.plan.spell.apCost);
    expect(after.mana).toBe(before.mana - result.value.plan.spell.manaCost);
  });

  it('emits a rejection event for an illegal cast and spends nothing', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id], mana: 1 });

    const mark = ctx.bus.mark();
    expect(castSpell(ctx, caster, BOLT.id, { x: 5, y: 4 }).ok).toBe(false);
    expect(since(ctx, mark, 'cast.rejected')).toHaveLength(1);
    expect(ctx.world.resources.get(caster)!.mana).toBe(1);
  });
});

describe('entropy and backlash', () => {
  it('never risks backlash below capacity', () => {
    const ctx = makeContext();
    const caster = spawn(ctx, { x: 4, y: 4 }, { heatCapacity: 20 });
    expect(gainEntropy(ctx, caster, 10).outcome).toBe('none');
    expect(gainEntropy(ctx, caster, 5).outcome).toBe('none');
  });

  it('reports overheat severity once past capacity', () => {
    const ctx = makeContext();
    const caster = spawn(ctx, { x: 4, y: 4 }, { heatCapacity: 10 });
    const roll = gainEntropy(ctx, caster, 25);
    expect(roll.severity).toBeCloseTo(15);
  });

  it('almost always backlashes when deep into the red', () => {
    let backlashes = 0;
    for (let seed = 0; seed < 40; seed++) {
      const ctx = makeContext({ seed });
      const caster = spawn(ctx, { x: 4, y: 4 }, { heatCapacity: 5 });
      if (gainEntropy(ctx, caster, 60).outcome !== 'none') backlashes += 1;
    }
    expect(backlashes).toBeGreaterThan(30);
  });

  it('is reproducible for a given seed', () => {
    const roll = (seed: string) => {
      const ctx = makeContext({ seed });
      const caster = spawn(ctx, { x: 4, y: 4 }, { heatCapacity: 5 });
      return gainEntropy(ctx, caster, 30).outcome;
    };
    expect(roll('fixed')).toBe(roll('fixed'));
  });

  it('vents heat down but never below zero', () => {
    const ctx = makeContext();
    const caster = ctx.world.spawn({
      label: 'Caster',
      glyph: 'c',
      team: 'player',
      coord: { x: 4, y: 4 },
      health: { max: 30 },
      resources: { heatCapacity: 20, heatDecay: 6 },
    });
    ctx.world.resources.get(caster)!.heat = 4;
    ventHeat(ctx, caster);
    expect(ctx.world.resources.get(caster)!.heat).toBe(0);
  });

  it('spends resources even when the cast fizzles', () => {
    const ctx = makeContext({ spells: ALL, seed: 'fizzle-hunt' });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id], heatCapacity: 1, mana: 100 });
    ctx.world.resources.get(caster)!.heat = 90;
    spawn(ctx, { x: 5, y: 4 });

    const manaBefore = ctx.world.resources.get(caster)!.mana;
    const result = castSpell(ctx, caster, BOLT.id, { x: 5, y: 4 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.backlash).not.toBe('none');
    expect(ctx.world.resources.get(caster)!.mana).toBeLessThan(manaBefore);
  });
});

describe('knockback', () => {
  it('moves a unit the full distance through open ground', () => {
    const ctx = makeContext();
    const victim = spawn(ctx, { x: 4, y: 4 });
    expect(applyKnockback(ctx, victim, { dx: 1, dy: 0 }, 3)).toBe(3);
    expect(ctx.world.positionOf(victim)).toEqual({ x: 7, y: 4 });
  });

  it('damages a unit slammed into a wall by the distance it did not travel', () => {
    const ctx = makeContext();
    const victim = spawn(ctx, { x: 7, y: 4 }, { mass: TUNING.knockback.referenceMass });

    const mark = ctx.bus.mark();
    applyKnockback(ctx, victim, { dx: 1, dy: 0 }, 5);

    // Stops at x=8 (x=9 is wall) with 4 tiles of momentum unspent.
    expect(ctx.world.positionOf(victim)).toEqual({ x: 8, y: 4 });
    const expected = 4 * TUNING.knockback.impactDamagePerTile;
    expect(damageTaken(ctx, mark, victim)).toBe(expected);
    expect(since(ctx, mark, 'entity.collided')[0]?.into).toBe('terrain');
  });

  it('scales impact damage with mass', () => {
    const light = makeContext();
    const lightVictim = spawn(light, { x: 7, y: 4 }, { mass: 5 });
    const lightMark = light.bus.mark();
    applyKnockback(light, lightVictim, { dx: 1, dy: 0 }, 5);

    const heavy = makeContext();
    const heavyVictim = spawn(heavy, { x: 7, y: 4 }, { mass: 20 });
    const heavyMark = heavy.bus.mark();
    applyKnockback(heavy, heavyVictim, { dx: 1, dy: 0 }, 5);

    expect(damageTaken(heavy, heavyMark, heavyVictim)).toBeGreaterThan(
      damageTaken(light, lightMark, lightVictim),
    );
  });

  it('hurts both parties in a body collision, the bystander less', () => {
    const ctx = makeContext();
    const victim = spawn(ctx, { x: 4, y: 4 });
    const bystander = spawn(ctx, { x: 6, y: 4 });

    const mark = ctx.bus.mark();
    applyKnockback(ctx, victim, { dx: 1, dy: 0 }, 4);

    const thrown = damageTaken(ctx, mark, victim);
    const struck = damageTaken(ctx, mark, bystander);
    expect(thrown).toBeGreaterThan(0);
    expect(struck).toBeGreaterThan(0);
    expect(struck).toBeLessThan(thrown);
    expect(ctx.world.positionOf(victim)).toEqual({ x: 5, y: 4 });
  });

  it('pushes directly away from a point', () => {
    const ctx = makeContext();
    const victim = spawn(ctx, { x: 5, y: 4 });
    pushFrom(ctx, victim, { x: 3, y: 4 }, 2);
    expect(ctx.world.positionOf(victim)).toEqual({ x: 7, y: 4 });
  });

  it('pulls toward a point without overshooting it', () => {
    const ctx = makeContext();
    const victim = spawn(ctx, { x: 7, y: 4 });
    pullToward(ctx, victim, { x: 4, y: 4 }, 10);
    expect(ctx.world.positionOf(victim)).toEqual({ x: 5, y: 4 });
  });

  it('cannot pull a unit that is already adjacent', () => {
    const ctx = makeContext();
    const victim = spawn(ctx, { x: 5, y: 4 });
    expect(pullToward(ctx, victim, { x: 4, y: 4 }, 3)).toBe(0);
  });
});

describe('simulation budget', () => {
  it('does not let forked children fork again', () => {
    // The structural guard against a combinatorial bomb: one split per cast,
    // not one split per vector per tile.
    const FORKER: SpellDefinition = {
      id: spellId('forker'),
      name: 'Forker',
      description: 'splits once',
      shape: { kind: 'projectile' },
      element: { kind: 'kinetic', potency: 1 },
      modifiers: [{ kind: 'fork', count: 4, afterTiles: 1 }],
      infusions: [],
      sockets: 6,
    };

    const ctx = makeContext({ spells: [FORKER] });
    const caster = spawn(ctx, { x: 4, y: 4 }, { team: 'player', spells: [FORKER.id] });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, FORKER.id, { x: 8, y: 4 });

    // Exactly one parent plus its four children.
    expect(since(ctx, mark, 'vector.spawned')).toHaveLength(5);
    expect(since(ctx, mark, 'vector.forked')).toHaveLength(1);
    expect(Math.max(...since(ctx, mark, 'vector.spawned').map((e) => e.depth))).toBe(1);
  });

  it('clips expansion at the vector budget and says so in the log', () => {
    const FORKER: SpellDefinition = {
      id: spellId('forker_capped'),
      name: 'Capped Forker',
      description: 'splits wide',
      shape: { kind: 'projectile' },
      element: { kind: 'kinetic', potency: 1 },
      modifiers: [{ kind: 'fork', count: 8, afterTiles: 1 }],
      infusions: [],
      sockets: 8,
    };

    const ctx = makeContext({ spells: [FORKER], budget: { maxVectors: 3 } });
    const caster = spawn(ctx, { x: 4, y: 4 }, { team: 'player', spells: [FORKER.id] });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, FORKER.id, { x: 8, y: 4 });

    expect(since(ctx, mark, 'vector.spawned').length).toBeLessThanOrEqual(3);
    expect(since(ctx, mark, 'budget.exceeded').some((e) => e.what === 'vectors')).toBe(true);
  });

  it('stops a self-feeding trigger chain at the depth limit', () => {
    const RECURSIVE: SpellDefinition = {
      id: spellId('recursive'),
      name: 'Recursive Burst',
      description: 'on_hit triggers a burst that triggers on_hit',
      shape: { kind: 'burst', radius: 1 },
      element: { kind: 'kinetic', potency: 1 },
      modifiers: [{ kind: 'trigger', on: 'on_hit', effect: burst('kinetic', 1, 3) }],
      infusions: [],
      sockets: 4,
    };

    const ctx = makeContext({ spells: [RECURSIVE] });
    const caster = spawn(ctx, { x: 2, y: 2 }, { team: 'player', spells: [RECURSIVE.id] });
    spawn(ctx, { x: 5, y: 5 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, RECURSIVE.id, { x: 5, y: 5 });

    const depths = since(ctx, mark, 'trigger.fired').map((e) => e.depth);
    expect(Math.max(...depths, 0)).toBeLessThanOrEqual(TUNING.simulation.maxTriggerDepth);
  });
});

describe('shapes', () => {
  it('stops a projectile at the first body', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [BOLT.id] });
    const first = spawn(ctx, { x: 4, y: 4 });
    const second = spawn(ctx, { x: 5, y: 4 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, BOLT.id, { x: 7, y: 4 });

    expect(damageTaken(ctx, mark, first)).toBeGreaterThan(0);
    expect(damageTaken(ctx, mark, second)).toBe(0);
  });

  it('passes a beam through every body in the line', () => {
    const BEAM: SpellDefinition = { ...BOLT, id: spellId('test_beam'), name: 'Beam', shape: { kind: 'beam' } };
    const ctx = makeContext({ spells: [BEAM] });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [BEAM.id] });
    const first = spawn(ctx, { x: 4, y: 4 });
    const second = spawn(ctx, { x: 5, y: 4 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, BEAM.id, { x: 7, y: 4 });

    expect(damageTaken(ctx, mark, first)).toBeGreaterThan(0);
    expect(damageTaken(ctx, mark, second)).toBeGreaterThan(0);
  });

  it('arcs a chain between separate bodies, once each', () => {
    const ctx = makeContext({ spells: ALL });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [CHAIN.id] });
    const a = spawn(ctx, { x: 4, y: 4 });
    const b = spawn(ctx, { x: 6, y: 4 });
    const c = spawn(ctx, { x: 6, y: 6 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, CHAIN.id, { x: 4, y: 4 });

    for (const victim of [a, b, c]) expect(damageTaken(ctx, mark, victim)).toBeGreaterThan(0);
    expect(since(ctx, mark, 'chain.jumped')).toHaveLength(2);
  });

  it('reaches further along a conductive surface', () => {
    const build = (wet: boolean) => {
      const ctx = makeContext({ spells: ALL });
      const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [CHAIN.id] });
      const first = spawn(ctx, { x: 3, y: 1 });
      // 5 tiles from `first`: outside the base chainRange of 3, inside 3+2.
      const distant = spawn(ctx, { x: 8, y: 1 });
      if (wet) paint(ctx, 'water', [{ x: 3, y: 1 }]);
      const mark = ctx.bus.mark();
      castSpell(ctx, caster, CHAIN.id, { x: 3, y: 1 });
      return { ctx, mark, distant, first };
    };

    const dry = build(false);
    expect(damageTaken(dry.ctx, dry.mark, dry.distant)).toBe(0);

    const wet = build(true);
    expect(damageTaken(wet.ctx, wet.mark, wet.distant)).toBeGreaterThan(0);
  });

  it('centres an aura on the caster and spares allies when Safeguarded', () => {
    const SAFE_AURA: SpellDefinition = {
      ...AURA,
      id: spellId('safe_aura'),
      infusions: [{ kind: 'safeguard', magnitude: 1 }],
    };
    const ctx = makeContext({ spells: [SAFE_AURA] });
    const caster = spawn(ctx, { x: 4, y: 4 }, { team: 'player', spells: [SAFE_AURA.id] });
    const ally = spawn(ctx, { x: 5, y: 4 }, { team: 'player' });
    const foe = spawn(ctx, { x: 3, y: 4 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, SAFE_AURA.id, { x: 4, y: 4 });

    expect(damageTaken(ctx, mark, foe)).toBeGreaterThan(0);
    expect(damageTaken(ctx, mark, ally)).toBe(0);
    expect(damageTaken(ctx, mark, caster)).toBe(0);
  });

  it('falls off with distance from a burst centre', () => {
    const BURST: SpellDefinition = {
      id: spellId('test_burst'),
      name: 'Burst',
      description: 'area',
      shape: { kind: 'burst', radius: 2 },
      element: { kind: 'kinetic', potency: 1 },
      modifiers: [],
      infusions: [],
      sockets: 4,
    };
    const ctx = makeContext({ spells: [BURST] });
    const caster = spawn(ctx, { x: 1, y: 1 }, { team: 'player', spells: [BURST.id] });
    const centre = spawn(ctx, { x: 5, y: 5 });
    const edge = spawn(ctx, { x: 7, y: 5 });

    const mark = ctx.bus.mark();
    castSpell(ctx, caster, BURST.id, { x: 5, y: 5 });

    expect(damageTaken(ctx, mark, centre)).toBeGreaterThan(damageTaken(ctx, mark, edge));
    expect(damageTaken(ctx, mark, edge)).toBeGreaterThan(0);
  });

  it('applies the element signature status on a hit', () => {
    const FROST: SpellDefinition = { ...BOLT, id: spellId('frost'), element: { kind: 'cryo', potency: 1 } };
    const ctx = makeContext({ spells: [FROST] });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [FROST.id] });
    const victim = spawn(ctx, { x: 4, y: 4 });

    castSpell(ctx, caster, FROST.id, { x: 4, y: 4 });
    expect(ctx.world.hasStatus(victim, 'chilled')).toBe(true);
  });

  it('runs an on_hit trigger only when the spell connects', () => {
    const TRIGGERED: SpellDefinition = {
      ...BOLT,
      id: spellId('triggered'),
      modifiers: [{ kind: 'trigger', on: 'on_hit', effect: damage('pyro', 5) }],
    };
    const ctx = makeContext({ spells: [TRIGGERED] });
    const caster = spawn(ctx, { x: 1, y: 4 }, { team: 'player', spells: [TRIGGERED.id] });

    const missMark = ctx.bus.mark();
    castSpell(ctx, caster, TRIGGERED.id, { x: 6, y: 4 });
    expect(since(ctx, missMark, 'trigger.fired').filter((e) => e.trigger === 'on_hit')).toHaveLength(0);

    spawn(ctx, { x: 4, y: 4 });
    const hitMark = ctx.bus.mark();
    castSpell(ctx, caster, TRIGGERED.id, { x: 6, y: 4 });
    expect(since(ctx, hitMark, 'trigger.fired').filter((e) => e.trigger === 'on_hit')).toHaveLength(1);
  });
});
