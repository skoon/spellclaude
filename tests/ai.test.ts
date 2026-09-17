import { describe, expect, it } from 'vitest';
import { spellId } from '../src/core/ids';
import type { SpellDefinition } from '../src/spells/nodes';
import { chooseAction } from '../src/ai/utilityAi';
import { forecastSpell } from '../src/ai/estimate';
import { castSpell } from '../src/execution/pipeline';
import { executeTelegraph, publishTelegraph } from '../src/ai/telegraph';
import { applyStatus } from '../src/status/apply';
import { createSurfaceAt } from '../src/execution/surfaceSystem';
import { damageTaken, makeContext, since, spawn } from './helpers';

const BOLT: SpellDefinition = {
  id: spellId('ai_bolt'),
  name: 'AI Bolt',
  description: 'plain projectile',
  shape: { kind: 'projectile' },
  element: { kind: 'kinetic', potency: 1 },
  modifiers: [],
  infusions: [],
  sockets: 4,
};

const BIG_BURST: SpellDefinition = {
  id: spellId('ai_burst'),
  name: 'AI Burst',
  description: 'wide area',
  shape: { kind: 'burst', radius: 2 },
  element: { kind: 'kinetic', potency: 1.5 },
  modifiers: [],
  infusions: [],
  sockets: 4,
};

const brain = { profile: 'test', preferredRange: 4, aggression: 0.8 };

describe('spell forecasting', () => {
  it('reports the tiles a burst will cover and who is standing in them', () => {
    const ctx = makeContext({ spells: [BIG_BURST] });
    const caster = spawn(ctx, { x: 1, y: 4 }, { spells: [BIG_BURST.id] });
    const foe = spawn(ctx, { x: 5, y: 4 }, { team: 'player' });

    const spell = ctx.spell(BIG_BURST.id)!;
    const forecast = forecastSpell(ctx, caster, spell, { x: 5, y: 4 });

    expect(forecast.tiles).toContainEqual({ x: 5, y: 4 });
    expect(forecast.enemiesHit).toContain(foe);
    expect(forecast.estimatedDamage).toBeGreaterThan(0);
  });

  it('stops a projectile forecast at the first body', () => {
    const ctx = makeContext({ spells: [BOLT] });
    const caster = spawn(ctx, { x: 1, y: 4 }, { spells: [BOLT.id] });
    spawn(ctx, { x: 3, y: 4 }, { team: 'player' });

    const forecast = forecastSpell(ctx, caster, ctx.spell(BOLT.id)!, { x: 6, y: 4 });
    expect(forecast.tiles).toContainEqual({ x: 3, y: 4 });
    expect(forecast.tiles).not.toContainEqual({ x: 4, y: 4 });
  });

  it('counts allies separately from enemies', () => {
    const ctx = makeContext({ spells: [BIG_BURST] });
    const caster = spawn(ctx, { x: 1, y: 4 }, { spells: [BIG_BURST.id] });
    const ally = spawn(ctx, { x: 4, y: 4 });
    const foe = spawn(ctx, { x: 5, y: 4 }, { team: 'player' });

    const forecast = forecastSpell(ctx, caster, ctx.spell(BIG_BURST.id)!, { x: 5, y: 4 });
    expect(forecast.alliesHit).toContain(ally);
    expect(forecast.enemiesHit).toContain(foe);
    expect(forecast.estimatedFriendlyDamage).toBeGreaterThan(0);
  });

  it('flags a lethal shot', () => {
    const ctx = makeContext({ spells: [BIG_BURST] });
    const caster = spawn(ctx, { x: 1, y: 4 }, { spells: [BIG_BURST.id] });
    const doomed = spawn(ctx, { x: 4, y: 4 }, { team: 'player', hp: 3 });

    const forecast = forecastSpell(ctx, caster, ctx.spell(BIG_BURST.id)!, { x: 4, y: 4 });
    expect(forecast.likelyKills).toContain(doomed);
  });

  it('accounts for combos the victim is already set up for', () => {
    const build = (frozen: boolean) => {
      const ctx = makeContext({ spells: [BOLT] });
      const caster = spawn(ctx, { x: 1, y: 4 }, { spells: [BOLT.id] });
      const victim = spawn(ctx, { x: 4, y: 4 }, { team: 'player' });
      if (frozen) applyStatus(ctx, victim, 'frozen', 2);
      return forecastSpell(ctx, caster, ctx.spell(BOLT.id)!, { x: 4, y: 4 }).estimatedDamage;
    };
    expect(build(true)).toBeGreaterThan(build(false));
  });
});

describe('action selection', () => {
  it('shoots rather than shuffles when a target is already in range', () => {
    const ctx = makeContext({ spells: [BOLT] });
    const thinker = ctx.world.spawn({
      label: 'Thinker',
      glyph: 't',
      team: 'hostile',
      coord: { x: 4, y: 4 },
      health: { max: 30 },
      resources: { apMax: 4, manaMax: 100, mana: 100, heatCapacity: 100 },
      spells: [BOLT.id],
      brain,
    });
    spawn(ctx, { x: 7, y: 4 }, { team: 'player', hp: 20 });

    const decision = chooseAction(ctx, thinker);
    expect(decision.kind === 'cast' || decision.kind === 'move_cast').toBe(true);
  });

  it('repositions when nothing can be hit from here', () => {
    const ctx = makeContext({
      // A long corridor with the target well beyond the bolt's 7-tile range.
      map: [
        '#'.repeat(22),
        `#${'.'.repeat(20)}#`,
        '#'.repeat(22),
      ],
      spells: [BOLT],
    });
    const thinker = ctx.world.spawn({
      label: 'Thinker',
      glyph: 't',
      team: 'hostile',
      coord: { x: 1, y: 1 },
      health: { max: 30 },
      resources: { apMax: 3, manaMax: 100, mana: 100, heatCapacity: 100 },
      spells: [BOLT.id],
      brain: { ...brain, preferredRange: 2 },
    });
    spawn(ctx, { x: 19, y: 1 }, { team: 'player' });

    const decision = chooseAction(ctx, thinker);
    expect(decision.kind).toBe('move');
    if (decision.kind !== 'move') return;
    // It closes the gap rather than drifting away.
    expect(decision.to.x).toBeGreaterThan(1);
  });

  it('prefers the target it can exploit the board against', () => {
    const ctx = makeContext({ spells: [BOLT] });
    const thinker = ctx.world.spawn({
      label: 'Thinker',
      glyph: 't',
      team: 'hostile',
      coord: { x: 4, y: 1 },
      health: { max: 30 },
      resources: { apMax: 4, manaMax: 100, mana: 100, heatCapacity: 100 },
      spells: [BOLT.id],
      brain,
    });
    const ordinary = spawn(ctx, { x: 2, y: 4 }, { team: 'player', hp: 30 });
    const frozen = spawn(ctx, { x: 6, y: 4 }, { team: 'player', hp: 30 });
    applyStatus(ctx, frozen, 'frozen', 3);

    const decision = chooseAction(ctx, thinker);
    expect(decision.kind === 'cast' || decision.kind === 'move_cast').toBe(true);
    if (decision.kind !== 'cast' && decision.kind !== 'move_cast') return;
    // The frozen target is worth 2.5x through the shatter combo.
    expect(decision.forecast.enemiesHit).toContain(frozen);
    expect(decision.forecast.enemiesHit).not.toContain(ordinary);
  });

  it('avoids standing in a fire when repositioning', () => {
    const ctx = makeContext({ spells: [] });
    const thinker = ctx.world.spawn({
      label: 'Thinker',
      glyph: 't',
      team: 'hostile',
      coord: { x: 4, y: 4 },
      health: { max: 30 },
      resources: { apMax: 3, manaMax: 10, heatCapacity: 100 },
      brain,
    });
    spawn(ctx, { x: 8, y: 4 }, { team: 'player' });
    for (let y = 1; y <= 8; y++) createSurfaceAt(ctx, { x: 5, y }, 'fire', 5, 5);

    for (let i = 0; i < 10; i++) {
      const decision = chooseAction(ctx, thinker);
      if (decision.kind !== 'move') continue;
      expect(ctx.grid.surfaceAt(decision.to)?.kind).not.toBe('fire');
    }
  });

  it('is reproducible for a given seed', () => {
    const decide = (seed: string) => {
      const ctx = makeContext({ spells: [BOLT], seed });
      const thinker = ctx.world.spawn({
        label: 'Thinker',
        glyph: 't',
        team: 'hostile',
        coord: { x: 4, y: 4 },
        health: { max: 30 },
        resources: { apMax: 4, manaMax: 100, mana: 100, heatCapacity: 100 },
        spells: [BOLT.id],
        brain,
      });
      spawn(ctx, { x: 7, y: 4 }, { team: 'player' });
      return JSON.stringify(chooseAction(ctx, thinker));
    };
    expect(decide('fixed')).toBe(decide('fixed'));
  });
});

describe('telegraphs', () => {
  it('publishes intent for the following round, and does not act yet', () => {
    const ctx = makeContext({ spells: [BOLT] });
    const thinker = ctx.world.spawn({
      label: 'Thinker',
      glyph: 't',
      team: 'hostile',
      coord: { x: 4, y: 4 },
      health: { max: 30 },
      resources: { apMax: 4, manaMax: 100, mana: 100, heatCapacity: 100 },
      spells: [BOLT.id],
      brain,
    });
    const target = spawn(ctx, { x: 7, y: 4 }, { team: 'player' });

    const mark = ctx.bus.mark();
    const telegraph = publishTelegraph(ctx, thinker);

    expect(telegraph).not.toBeNull();
    expect(telegraph!.round).toBe(ctx.round + 1);
    expect(since(ctx, mark, 'telegraph.published')).toHaveLength(1);
    expect(damageTaken(ctx, mark, target)).toBe(0);
  });

  it('refuses to execute a telegraph before its round', () => {
    const ctx = makeContext({ spells: [BOLT] });
    const thinker = ctx.world.spawn({
      label: 'Thinker',
      glyph: 't',
      team: 'hostile',
      coord: { x: 4, y: 4 },
      health: { max: 30 },
      resources: { apMax: 4, manaMax: 100, mana: 100, heatCapacity: 100 },
      spells: [BOLT.id],
      brain,
    });
    spawn(ctx, { x: 7, y: 4 }, { team: 'player' });

    publishTelegraph(ctx, thinker);
    expect(executeTelegraph(ctx, thinker)).toBe(false);
  });

  it('carries out the published intent on the next round', () => {
    const ctx = makeContext({ spells: [BOLT] });
    const thinker = ctx.world.spawn({
      label: 'Thinker',
      glyph: 't',
      team: 'hostile',
      coord: { x: 4, y: 4 },
      health: { max: 30 },
      resources: { apMax: 4, manaMax: 100, mana: 100, heatCapacity: 100 },
      spells: [BOLT.id],
      brain,
    });
    // A realistic target: against a 100 HP dummy the AI would correctly judge a
    // 10-damage bolt not worth taking over a better firing position.
    const target = spawn(ctx, { x: 7, y: 4 }, { team: 'player', hp: 18 });

    publishTelegraph(ctx, thinker);
    ctx.round += 1;

    const mark = ctx.bus.mark();
    expect(executeTelegraph(ctx, thinker)).toBe(true);
    expect(since(ctx, mark, 'telegraph.executed')).toHaveLength(1);
    expect(damageTaken(ctx, mark, target)).toBeGreaterThan(0);
    // Intent is spent, not repeated.
    expect(ctx.world.intents.get(thinker)?.telegraph).toBeNull();
  });

  it('sends the projectile through exactly the tiles the forecast promised', () => {
    // The telegraph overlay is drawn from the forecast, so if the simulated
    // trajectory diverges from it the warning is showing tiles the shot never
    // crosses. Diagonal-ish angles are where a heading snapped to eight grid
    // directions used to drift off the forecast line.
    for (const target of [
      { x: 7, y: 4 },
      { x: 7, y: 5 },
      { x: 7, y: 6 },
      { x: 5, y: 8 },
      { x: 2, y: 8 },
    ]) {
      const ctx = makeContext({ spells: [BOLT] });
      const caster = spawn(ctx, { x: 4, y: 4 }, { team: 'player', spells: [BOLT.id] });
      const forecast = forecastSpell(ctx, caster, ctx.spell(BOLT.id)!, target);

      const mark = ctx.bus.mark();
      castSpell(ctx, caster, BOLT.id, target);
      const travelled = since(ctx, mark, 'vector.moved').map((e) => e.to);

      for (const [index, tile] of forecast.tiles.entries()) {
        expect(travelled[index], `aimed at ${target.x},${target.y}`).toEqual(tile);
      }
      expect(travelled).toContainEqual(target);
    }
  });

  it('fires at the telegraphed tile even after the target steps aside', () => {
    // The telegraph is a contract: silently re-aiming would make it a lie.
    const ctx = makeContext({ spells: [BOLT] });
    const thinker = ctx.world.spawn({
      label: 'Thinker',
      glyph: 't',
      team: 'hostile',
      coord: { x: 4, y: 4 },
      health: { max: 30 },
      resources: { apMax: 4, manaMax: 100, mana: 100, heatCapacity: 100 },
      spells: [BOLT.id],
      brain,
    });
    const target = spawn(ctx, { x: 7, y: 4 }, { team: 'player', hp: 18 });

    const telegraph = publishTelegraph(ctx, thinker)!;
    ctx.round += 1;
    ctx.world.placeAt(target, { x: 7, y: 7 });

    const mark = ctx.bus.mark();
    executeTelegraph(ctx, thinker);
    expect(damageTaken(ctx, mark, target)).toBe(0);
    expect(telegraph.kind === 'spell' || telegraph.kind === 'move_spell').toBe(true);
  });
});
