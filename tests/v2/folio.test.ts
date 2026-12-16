import { describe, expect, it } from 'vitest';
import type { Glyph } from '../../src/api/editor';
import { newProfile } from '../../src/expedition/codex';
import { CACHE_CHOICES, MERCHANT, STYLE, isRare } from '../../src/expedition/content';
import { threatBudget } from '../../src/expedition/encounters';
import { SATCHEL_LIMIT, glyphKey } from '../../src/expedition/inventory';
import { FOLIO_LAYERS, SCRIPTORIUM_SPACING, allPaths, generateMap, validateMap } from '../../src/expedition/map';
import {
  buyWare,
  chooseCache,
  dismantleGlyph,
  enterNode,
  leaveMerchant,
  newSession,
  scoutNode,
  startExpedition,
  styleBounty,
} from '../../src/expedition/session';
import type { FolioMap, MapNode, Session, Stage } from '../../src/expedition/types';

const veteran = (): Session => ({ ...newSession(), profile: { ...newProfile(), runs: 1 } });

/** A run standing at the entry of a two-node map whose second node is `kind`. */
function before(kind: MapNode['kind'], ink = 0): Session {
  const session = startExpedition(veteran(), 'hearthwright', 'folio-test').session;
  const map: FolioMap = {
    layers: 3,
    nodes: [
      { id: '0-0', layer: 0, column: 0, kind: 'skirmish', next: ['1-0'] },
      { id: '1-0', layer: 1, column: 0, kind, next: ['2-0'] },
      { id: '2-0', layer: 2, column: 0, kind: 'warden', next: [] },
    ],
  };
  session.run!.map = map;
  session.run!.position = '0-0';
  session.run!.visited = ['0-0'];
  session.run!.ink = ink;
  return session;
}

const at = <K extends Stage['kind']>(session: Session, kind: K): Extract<Stage, { kind: K }> => {
  const stage = session.run!.stage;
  if (stage.kind !== kind) throw new Error(`Expected the ${kind} stage, found ${stage.kind}`);
  return stage as Extract<Stage, { kind: K }>;
};

describe('the eleven-layer Folio', () => {
  const maps = Array.from({ length: 150 }, (_, i) => generateMap(`folio-${i}`));

  it('obeys every path rule across many seeds, from one entry fight to one Warden', () => {
    maps.forEach((map, i) => {
      expect(validateMap(map), `seed folio-${i}`).toEqual([]);
      expect(map.layers).toBe(FOLIO_LAYERS);
      expect(map.nodes.filter((n) => n.layer === 0).map((n) => n.kind)).toEqual(['skirmish']);
      expect(map.nodes.filter((n) => n.layer === FOLIO_LAYERS - 1).map((n) => n.kind)).toEqual(['warden']);
    });
  });

  it('is three to five nodes wide between the entry and the Warden', () => {
    for (const map of maps) {
      for (let layer = 1; layer < FOLIO_LAYERS - 1; layer++) {
        const width = map.nodes.filter((n) => n.layer === layer).length;
        expect(width).toBeGreaterThanOrEqual(3);
        expect(width).toBeLessThanOrEqual(5);
      }
    }
  });

  it('forks often: on average more than 1.6 ways on, and over 40% of nodes fork (the most links that never cross is the two widths less one)', () => {
    const forks = maps.flatMap((map) => map.nodes.filter((n) => n.layer > 0 && n.layer < FOLIO_LAYERS - 1).map((n) => n.next.length));
    const average = forks.reduce((a, b) => a + b, 0) / forks.length;
    expect(average).toBeGreaterThan(1.6);
    expect(forks.filter((n) => n >= 2).length / forks.length).toBeGreaterThan(0.4);
  });

  it('puts Merchants and Caches on the map, never a Merchant on layer 1, and at most one Merchant on any path', () => {
    const kinds = new Set(maps.flatMap((m) => m.nodes.map((n) => n.kind)));
    expect(kinds.has('merchant')).toBe(true);
    expect(kinds.has('cache')).toBe(true);
    for (const map of maps.slice(0, 20)) {
      expect(map.nodes.some((n) => n.kind === 'merchant' && n.layer === 1)).toBe(false);
      for (const path of allPaths(map)) expect(path.filter((n) => n.kind === 'merchant').length).toBeLessThanOrEqual(1);
    }
  });

  it('keeps a Scriptorium within reach on every path', () => {
    for (const map of maps.slice(0, 20)) {
      for (const path of allPaths(map)) {
        const stops = [0, ...path.filter((n) => n.kind === 'scriptorium').map((n) => n.layer), FOLIO_LAYERS - 1];
        for (let i = 1; i < stops.length; i++) expect(stops[i]! - stops[i - 1]!).toBeLessThanOrEqual(SCRIPTORIUM_SPACING);
      }
    }
  });

  it('the validator names a second Merchant and a Merchant on layer 1', () => {
    const map = generateMap('two-merchants');
    const path = allPaths(map)[0]!;
    path[1]!.kind = 'merchant';
    path[2]!.kind = 'merchant';
    const problems = validateMap(map);
    expect(problems.some((p) => p.includes('a Merchant on layer 1'))).toBe(true);
    expect(problems.some((p) => p.includes('more than one Merchant'))).toBe(true);
  });

  it('climbs more gently: 6 + 2 per layer, +8 for an Elite', () => {
    expect(threatBudget(0, false)).toBe(6);
    expect(threatBudget(9, false)).toBe(24);
    expect(threatBudget(5, true)).toBe(24);
  });
});

describe('the Merchant', () => {
  it('sells two common glyphs, one rare and a draught, all different, the same stock for the same seed', () => {
    const shop = at(enterNode(before('merchant'), '1-0').session, 'merchant');
    expect(shop.wares.map((w) => w.kind)).toEqual(['glyph', 'glyph', 'glyph', 'draught']);
    const glyphs = shop.wares.flatMap((w) => (w.kind === 'glyph' ? [w.glyph] : []));
    expect(new Set(glyphs.map(glyphKey)).size).toBe(3);
    expect(glyphs.map(isRare)).toEqual([false, false, true]);
    expect(shop.wares.map((w) => w.price)).toEqual([MERCHANT.common, MERCHANT.common, MERCHANT.rare, MERCHANT.draught.price]);
    expect(at(enterNode(before('merchant'), '1-0').session, 'merchant')).toEqual(shop);
  });

  it('takes Ink for a glyph, once, and refuses what you cannot afford', () => {
    const shop = enterNode(before('merchant', 20), '1-0').session;
    expect(buyWare(shop, 2).rejection).toBe('not_enough_ink');
    const bought = buyWare(shop, 0);
    expect(bought.rejection).toBeNull();
    const ware = at(shop, 'merchant').wares[0]!;
    expect(bought.session.run!.satchel).toContainEqual((ware as Extract<typeof ware, { kind: 'glyph' }>).glyph);
    expect(bought.session.run!.ink).toBe(20 - MERCHANT.common);
    expect(buyWare(bought.session, 0).rejection).toBe('sold_out');
    expect(buyWare(shop, 9).rejection).toBe('no_such_option');
  });

  it('sells a draught that heals, never past full', () => {
    const shop = enterNode(before('merchant', 30), '1-0').session;
    shop.run!.hp = shop.run!.maxHp - 3;
    const drunk = buyWare(shop, 3);
    expect(drunk.rejection).toBeNull();
    expect(drunk.session.run!.hp).toBe(drunk.session.run!.maxHp);
    expect(drunk.session.run!.ink).toBe(30 - MERCHANT.draught.price);
  });

  it('refuses a glyph when the Satchel is full; you can sell (dismantle) there, and leave', () => {
    const shop = enterNode(before('merchant', 50), '1-0').session;
    shop.run!.satchel = Array.from({ length: SATCHEL_LIMIT }, (): Glyph => ({ family: 'inflection', id: 'far' }));
    expect(buyWare(shop, 0).rejection).toBe('satchel_full');
    const sold = dismantleGlyph(shop, 0);
    expect(sold.rejection).toBeNull();
    expect(buyWare(sold.session, 0).rejection).toBeNull();
    expect(leaveMerchant(shop).session.run!.stage).toEqual({ kind: 'map' });
  });
});

describe('the Sealed Cache', () => {
  it('offers three different glyphs, the first rare, and hands the chosen one to the loot screen', () => {
    const cache = enterNode(before('cache'), '1-0').session;
    const { glyphs } = at(cache, 'cache');
    expect(glyphs).toHaveLength(CACHE_CHOICES);
    expect(new Set(glyphs.map(glyphKey)).size).toBe(CACHE_CHOICES);
    expect(isRare(glyphs[0]!)).toBe(true);
    const chosen = chooseCache(cache, 1);
    expect(chosen.rejection).toBeNull();
    expect(chosen.session.run!.stage).toEqual({ kind: 'loot', node: '1-0', ink: 0, glyphs: [glyphs[1]], then: 'map', bounty: [] });
    expect(chooseCache(cache, 5).rejection).toBe('no_such_option');
  });
});

describe('the style bounty', () => {
  it('pays for extra kills in one cast, terrain reactions (capped) and an untouched win', () => {
    expect(styleBounty({ startHp: 20, extraKills: 2, reactions: 7 }, 20)).toEqual([
      { reason: '2 extra kills in a single cast', ink: 2 * STYLE.extraKill },
      { reason: '7 terrain reactions set off', ink: STYLE.reactionCap },
      { reason: 'Won without losing HP', ink: STYLE.untouched },
    ]);
    expect(styleBounty({ startHp: 20, extraKills: 1, reactions: 1 }, 12)).toEqual([
      { reason: '1 extra kill in a single cast', ink: STYLE.extraKill },
      { reason: '1 terrain reaction set off', ink: STYLE.reaction },
    ]);
    expect(styleBounty({ startHp: 20, extraKills: 0, reactions: 0 }, 5)).toEqual([]);
  });

  it('starts a tally when a fight begins', () => {
    const fight = enterNode(before('skirmish'), '1-0').session;
    expect(fight.run!.style).toEqual({ startHp: fight.run!.hp, extraKills: 0, reactions: 0 });
  });
});

describe('scouting', () => {
  it('names exactly the foes you then meet', () => {
    const session = before('elite');
    const scouted = scoutNode(session.run!, '1-0');
    expect(scouted.length).toBeGreaterThan(0);
    const met = enterNode(session, '1-0').session.run!.encounter!.battle.units.filter((u) => u.team === 'hostile').map((u) => u.name);
    expect(scouted).toEqual(met);
  });

  it('is empty for anything that is not a fight', () => {
    expect(scoutNode(before('merchant').run!, '1-0')).toEqual([]);
    expect(scoutNode(before('cache').run!, '1-0')).toEqual([]);
  });
});
