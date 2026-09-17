import { describe, expect, it } from 'vitest';
import { spellId } from '../src/core/ids';
import type { SpellDefinition } from '../src/spells/nodes';
import { Battle } from '../src/combat/encounter';
import { castAction, moveAction, movementOptions, waitAction } from '../src/combat/actions';
import { applyStatus } from '../src/status/apply';
import { createSurfaceAt } from '../src/execution/surfaceSystem';
import { buildDemoScenario } from '../src/content/encounters';
import { damageTaken, makeContext, since, spawn } from './helpers';

const BOLT: SpellDefinition = {
  id: spellId('combat_bolt'),
  name: 'Combat Bolt',
  description: 'plain projectile',
  shape: { kind: 'projectile' },
  element: { kind: 'kinetic', potency: 1 },
  modifiers: [],
  infusions: [],
  sockets: 4,
};

const brain = { profile: 'test', preferredRange: 3, aggression: 0.8 };

function battlefield() {
  const ctx = makeContext({ spells: [BOLT] });
  const player = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id], hp: 40, ap: 4 });
  const enemy = ctx.world.spawn({
    label: 'Enemy',
    glyph: 'e',
    team: 'hostile',
    coord: { x: 7, y: 4 },
    health: { max: 20 },
    resources: { apMax: 4, manaMax: 100, mana: 100, heatCapacity: 100, heatDecay: 4 },
    spells: [BOLT.id],
    brain,
  });
  return { ctx, player, enemy };
}

describe('actions', () => {
  it('spends one AP per tile walked', () => {
    const ctx = makeContext();
    const walker = spawn(ctx, { x: 2, y: 4 }, { ap: 5 });

    const result = moveAction(ctx, walker, { x: 5, y: 4 });
    expect(result.ok).toBe(true);
    expect(ctx.world.positionOf(walker)).toEqual({ x: 5, y: 4 });
    expect(ctx.world.resources.get(walker)!.ap).toBe(2);
  });

  it('refuses to move a rooted unit', () => {
    const ctx = makeContext();
    const walker = spawn(ctx, { x: 2, y: 4 });
    applyStatus(ctx, walker, 'rooted', 2);

    const result = moveAction(ctx, walker, { x: 4, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('rooted');
    expect(movementOptions(ctx, walker)).toEqual([]);
  });

  it('charges only for the tiles actually covered when a move is cut short', () => {
    const ctx = makeContext();
    const walker = spawn(ctx, { x: 2, y: 4 }, { ap: 6, hp: 200 });
    // A wall of fire the walker stops in.
    createSurfaceAt(ctx, { x: 4, y: 4 }, 'fire', 5, 5);
    const other = spawn(ctx, { x: 5, y: 4 });
    void other;

    const before = ctx.world.resources.get(walker)!.ap;
    const result = moveAction(ctx, walker, { x: 4, y: 4 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(ctx.world.resources.get(walker)!.ap).toBe(before - result.value);
  });

  it('bank a turn to shed extra heat', () => {
    const ctx = makeContext();
    const caster = spawn(ctx, { x: 2, y: 4 });
    const resources = ctx.world.resources.get(caster)!;
    resources.heat = 10;
    resources.heatDecay = 4;

    waitAction(ctx, caster);
    expect(resources.heat).toBe(6);
  });

  it('surfaces a cast rejection through the action result', () => {
    const ctx = makeContext({ spells: [BOLT] });
    const caster = spawn(ctx, { x: 2, y: 4 }, { team: 'player', spells: [BOLT.id], mana: 1 });
    const result = castAction(ctx, caster, BOLT.id, { x: 5, y: 4 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toEqual({ cast: 'not_enough_mana' });
  });
});

describe('round structure', () => {
  it('opens round 1 with enemies telegraphing but not acting', () => {
    const { ctx, player } = battlefield();
    const battle = new Battle(ctx);

    const mark = ctx.bus.mark();
    battle.start();
    battle.endPlayerPhase();

    expect(since(ctx, mark, 'telegraph.published').length).toBeGreaterThan(0);
    expect(since(ctx, mark, 'telegraph.executed')).toHaveLength(0);
    expect(damageTaken(ctx, mark, player)).toBe(0);
    battle.dispose();
  });

  it('executes the telegraph published on the previous round', () => {
    const { ctx } = battlefield();
    const battle = new Battle(ctx);
    battle.start();
    battle.endPlayerPhase();

    const mark = ctx.bus.mark();
    battle.endPlayerPhase();
    expect(since(ctx, mark, 'telegraph.executed').length).toBeGreaterThan(0);
    battle.dispose();
  });

  it('refreshes AP and regenerates mana each round', () => {
    const { ctx, player } = battlefield();
    const battle = new Battle(ctx, { manaRegenPerRound: 10 });
    battle.start();

    const resources = ctx.world.resources.get(player)!;
    resources.ap = 0;
    resources.mana = 0;

    battle.endPlayerPhase();
    expect(resources.ap).toBe(resources.apMax);
    expect(resources.mana).toBe(10);
    battle.dispose();
  });

  it('ticks cooldowns down each round until they clear', () => {
    const { ctx, player } = battlefield();
    const battle = new Battle(ctx);
    battle.start();

    ctx.world.casters.get(player)!.cooldowns.set(BOLT.id, 2);
    battle.endPlayerPhase();
    expect(ctx.world.casters.get(player)!.cooldowns.get(BOLT.id)).toBe(1);
    battle.endPlayerPhase();
    expect(ctx.world.casters.get(player)!.cooldowns.has(BOLT.id)).toBe(false);
    battle.dispose();
  });

  it('propagates surfaces at round start', () => {
    const { ctx } = battlefield();
    const battle = new Battle(ctx);
    battle.start();
    createSurfaceAt(ctx, { x: 4, y: 4 }, 'fire', 5, 5);

    const mark = ctx.bus.mark();
    battle.endPlayerPhase();
    expect(since(ctx, mark, 'round.start').length).toBeGreaterThan(0);
    battle.dispose();
  });

  it('ends the battle once one side is gone', () => {
    const { ctx, enemy } = battlefield();
    const battle = new Battle(ctx);
    battle.start();

    ctx.world.healths.get(enemy)!.current = 0;
    ctx.world.despawn(enemy);

    const mark = ctx.bus.mark();
    expect(battle.endPlayerPhase()).toBe('player');
    expect(since(ctx, mark, 'battle.ended')[0]?.victor).toBe('player');
    expect(battle.outcome).toBe('player');
  });

  it('calls a draw once the round cap is reached', () => {
    const { ctx } = battlefield();
    const battle = new Battle(ctx, { maxRounds: 2 });
    battle.start();
    battle.endPlayerPhase();
    expect(battle.endPlayerPhase()).toBe('draw');
  });

  it('is inert once finished', () => {
    const { ctx, enemy } = battlefield();
    const battle = new Battle(ctx);
    battle.start();
    ctx.world.despawn(enemy);
    battle.endPlayerPhase();

    const mark = ctx.bus.mark();
    expect(battle.endPlayerPhase()).toBe('player');
    expect(since(ctx, mark, 'round.start')).toHaveLength(0);
  });
});

describe('full encounter', () => {
  it('plays a deterministic scripted battle from a seed', () => {
    const play = () => {
      const { ctx } = buildDemoScenario('golden-battle');
      const battle = new Battle(ctx, { maxRounds: 8 });
      battle.start();
      while (!battle.outcome) battle.endPlayerPhase();
      return {
        outcome: battle.outcome,
        round: battle.round,
        events: ctx.bus.history().length,
        digest: ctx.bus
          .history()
          .map((e) => e.kind)
          .join('|'),
      };
    };

    const first = play();
    const second = play();
    expect(first).toEqual(second);
    expect(first.events).toBeGreaterThan(50);
  });

  it('reaches a decision without the player acting at all', () => {
    // Left alone, the enemy AI should actually resolve the fight rather than
    // stalemating — proof the utility scoring has a usable gradient.
    const { ctx } = buildDemoScenario('unattended');
    const battle = new Battle(ctx, { maxRounds: 25 });
    battle.start();
    while (!battle.outcome) battle.endPlayerPhase();
    expect(battle.outcome).toBe('hostile');
  });

  it('never leaves two entities on the same tile', () => {
    const { ctx } = buildDemoScenario('occupancy');
    const battle = new Battle(ctx, { maxRounds: 10 });
    battle.start();
    while (!battle.outcome) {
      battle.endPlayerPhase();
      const seen = new Set<string>();
      for (const entity of ctx.world.livingEntities()) {
        const at = ctx.world.positionOf(entity)!;
        const key = `${at.x},${at.y}`;
        expect(seen.has(key), `two entities on ${key}`).toBe(false);
        seen.add(key);
      }
    }
  });

  it('never moves an entity into a wall', () => {
    const { ctx } = buildDemoScenario('walls');
    const battle = new Battle(ctx, { maxRounds: 10 });
    battle.start();
    while (!battle.outcome) battle.endPlayerPhase();

    for (const event of ctx.bus.history()) {
      if (event.kind !== 'entity.moved') continue;
      expect(ctx.grid.blocksMove(event.to), `moved into ${event.to.x},${event.to.y}`).toBe(false);
    }
  });
});
