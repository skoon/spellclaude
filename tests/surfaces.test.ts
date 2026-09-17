import { describe, expect, it } from 'vitest';
import { Grid } from '../src/grid/grid';
import { surfaceReaction, standingStatusFor } from '../src/surfaces/reactions';
import { surfaceTraits } from '../src/surfaces/surface';
import {
  applyElementToSurface,
  conduct,
  createSurfaceAt,
  propagateSurfaces,
} from '../src/execution/surfaceSystem';
import { moveEntityTo } from '../src/execution/movement';
import { damageTaken, line, makeContext, paint, since, spawn } from './helpers';

describe('reaction table', () => {
  it('maps the documented pairs', () => {
    expect(surfaceReaction('water', 'cryo')?.becomes).toBe('ice');
    expect(surfaceReaction('water', 'pyro')?.becomes).toBe('steam');
    expect(surfaceReaction('oil', 'pyro')?.becomes).toBe('fire');
    expect(surfaceReaction('ice', 'pyro')?.becomes).toBe('water');
    expect(surfaceReaction('fire', 'cryo')?.becomes).toBeNull();
    expect(surfaceReaction('toxic_cloud', 'pyro')?.detonationPower).toBeGreaterThan(0);
    expect(surfaceReaction('void_rift', 'radiant')?.becomes).toBeNull();
  });

  it('has no reaction for inert pairs', () => {
    expect(surfaceReaction('water', 'radiant')).toBeNull();
    expect(surfaceReaction('smoke', 'cryo')).toBeNull();
  });

  it('marks the right surfaces as conductive, flammable, and opaque', () => {
    expect(surfaceTraits('water').conductive).toBe(true);
    expect(surfaceTraits('oil').flammable).toBe(true);
    expect(surfaceTraits('smoke').blocksLineOfSight).toBe(true);
    expect(surfaceTraits('steam').blocksLineOfSight).toBe(true);
    expect(surfaceTraits('fire').tickDamage).toBeGreaterThan(0);
  });

  it('applies a contact status for liquids and hazards', () => {
    expect(standingStatusFor('water')?.status).toBe('wet');
    expect(standingStatusFor('oil')?.status).toBe('oiled');
    expect(standingStatusFor('fire')?.status).toBe('burning');
    expect(standingStatusFor('ice')).toBeNull();
  });
});

describe('surface reactions in the world', () => {
  it('freezes water into ice and roots whoever is standing in it', () => {
    const ctx = makeContext();
    paint(ctx, 'water', [{ x: 4, y: 4 }]);
    const victim = spawn(ctx, { x: 4, y: 4 });

    applyElementToSurface(ctx, { x: 4, y: 4 }, 'cryo', null);

    expect(ctx.grid.surfaceAt({ x: 4, y: 4 })?.kind).toBe('ice');
    expect(ctx.world.hasStatus(victim, 'rooted')).toBe(true);
  });

  it('turns water to steam under fire, blocking sight through the tile', () => {
    const ctx = makeContext();
    paint(ctx, 'water', [{ x: 4, y: 4 }]);

    applyElementToSurface(ctx, { x: 4, y: 4 }, 'pyro', null);
    expect(ctx.grid.surfaceAt({ x: 4, y: 4 })?.kind).toBe('steam');
    expect(ctx.grid.blocksLineOfSight({ x: 4, y: 4 })).toBe(true);
  });

  it('ignites oil and amplifies the hit that lit it', () => {
    const ctx = makeContext();
    paint(ctx, 'oil', [{ x: 4, y: 4 }]);

    const impact = applyElementToSurface(ctx, { x: 4, y: 4 }, 'pyro', null);
    expect(ctx.grid.surfaceAt({ x: 4, y: 4 })?.kind).toBe('fire');
    expect(impact.damageMultiplier).toBeGreaterThan(1);
  });

  it('detonates a toxic cloud struck by fire', () => {
    const ctx = makeContext();
    paint(ctx, 'toxic_cloud', [{ x: 4, y: 4 }]);
    const victim = spawn(ctx, { x: 4, y: 4 });

    const mark = ctx.bus.mark();
    applyElementToSurface(ctx, { x: 4, y: 4 }, 'pyro', null);
    expect(damageTaken(ctx, mark, victim)).toBeGreaterThan(0);
  });

  it('splashes a detonation onto adjacent bodies when the tile is empty', () => {
    const ctx = makeContext();
    paint(ctx, 'toxic_cloud', [{ x: 4, y: 4 }]);
    const bystander = spawn(ctx, { x: 5, y: 4 });

    const mark = ctx.bus.mark();
    applyElementToSurface(ctx, { x: 4, y: 4 }, 'pyro', null);
    expect(damageTaken(ctx, mark, bystander)).toBeGreaterThan(0);
  });
});

describe('conduction', () => {
  it('floods the whole connected pool and catches everyone in it', () => {
    const ctx = makeContext();
    const pool = line(4, 2, 7);
    paint(ctx, 'water', pool);

    const near = spawn(ctx, { x: 2, y: 4 });
    const far = spawn(ctx, { x: 7, y: 4 });
    const dry = spawn(ctx, { x: 2, y: 6 });

    const mark = ctx.bus.mark();
    conduct(ctx, { x: 4, y: 4 }, 'voltage', null);

    const event = since(ctx, mark, 'conduction')[0]!;
    expect(event.tiles).toHaveLength(pool.length);
    expect(event.affected).toContain(near);
    expect(event.affected).toContain(far);
    expect(event.affected).not.toContain(dry);
  });

  it('does not jump a gap in the pool', () => {
    const ctx = makeContext();
    paint(ctx, 'water', [
      { x: 2, y: 4 },
      { x: 3, y: 4 },
      { x: 6, y: 4 },
    ]);

    const mark = ctx.bus.mark();
    conduct(ctx, { x: 2, y: 4 }, 'voltage', null);
    expect(since(ctx, mark, 'conduction')[0]!.tiles).toHaveLength(2);
  });

  it('does nothing on a non-conductive surface', () => {
    const ctx = makeContext();
    paint(ctx, 'oil', [{ x: 4, y: 4 }]);
    const mark = ctx.bus.mark();
    conduct(ctx, { x: 4, y: 4 }, 'voltage', null);
    expect(since(ctx, mark, 'conduction')).toHaveLength(0);
  });
});

describe('propagation', () => {
  it('spreads fire into adjacent flammable terrain only', () => {
    const ctx = makeContext({
      map: [
        '#####',
        '#.".#',
        '#...#',
        '#####',
      ],
    });
    createSurfaceAt(ctx, { x: 1, y: 1 }, 'fire', 4, 4);

    const mark = ctx.bus.mark();
    propagateSurfaces(ctx);

    const spread = since(ctx, mark, 'surface.spread');
    expect(spread.map((e) => e.to)).toContainEqual({ x: 2, y: 1 });
    // Plain floor does not catch.
    expect(spread.map((e) => e.to)).not.toContainEqual({ x: 1, y: 2 });
  });

  it('does not let fire lit this round spread again the same round', () => {
    const ctx = makeContext({
      map: [
        '######',
        '#."""#',
        '######',
      ],
    });
    createSurfaceAt(ctx, { x: 1, y: 1 }, 'fire', 4, 4);

    propagateSurfaces(ctx);
    // Only the immediate neighbour catches on the first round.
    expect(ctx.grid.surfaceAt({ x: 2, y: 1 })?.kind).toBe('fire');
    expect(ctx.grid.surfaceAt({ x: 4, y: 1 })?.kind).toBeUndefined();
  });

  it('damages whoever is standing in a harmful surface', () => {
    const ctx = makeContext();
    const victim = spawn(ctx, { x: 4, y: 4 });
    paint(ctx, 'fire', [{ x: 4, y: 4 }], 5, 5);

    const mark = ctx.bus.mark();
    propagateSurfaces(ctx);
    expect(damageTaken(ctx, mark, victim)).toBe(surfaceTraits('fire').tickDamage);
  });

  it('decays surfaces until they disappear', () => {
    const ctx = makeContext();
    paint(ctx, 'smoke', [{ x: 4, y: 4 }], 2, 5);

    propagateSurfaces(ctx);
    expect(ctx.grid.surfaceAt({ x: 4, y: 4 })?.kind).toBe('smoke');
    propagateSurfaces(ctx);
    expect(ctx.grid.surfaceAt({ x: 4, y: 4 })).toBeNull();
  });
});

describe('surface contact on movement', () => {
  it('soaks a unit that walks into water', () => {
    const ctx = makeContext();
    const walker = spawn(ctx, { x: 3, y: 4 });
    paint(ctx, 'water', [{ x: 4, y: 4 }]);

    moveEntityTo(ctx, walker, { x: 4, y: 4 }, 'walk');
    expect(ctx.world.hasStatus(walker, 'wet')).toBe(true);
  });

  it('soaks a unit the moment water is poured onto its tile', () => {
    const ctx = makeContext();
    const standing = spawn(ctx, { x: 4, y: 4 });
    createSurfaceAt(ctx, { x: 4, y: 4 }, 'water', 4, 4);
    expect(ctx.world.hasStatus(standing, 'wet')).toBe(true);
  });

  it('refuses to put a surface inside a wall', () => {
    const ctx = makeContext();
    createSurfaceAt(ctx, { x: 0, y: 0 }, 'water', 4, 4);
    expect(ctx.grid.surfaceAt({ x: 0, y: 0 })).toBeNull();
  });
});

describe('ascii fixtures', () => {
  it('rejects a ragged map rather than guessing', () => {
    expect(() => Grid.fromAscii(['###', '##'])).toThrow(/Ragged/);
  });

  it('round-trips terrain through toAscii', () => {
    const rows = ['#####', '#.,"#', '#x.O#', '#####'];
    expect(Grid.fromAscii(rows).toAscii()).toEqual(rows);
  });
});
