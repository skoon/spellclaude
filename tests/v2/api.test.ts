import { describe, expect, it } from 'vitest';
import {
  addLink,
  analyze,
  blankIncantation,
  moveLink,
  placeGlyph,
  previewDrop,
  removeGlyph,
  removeLink,
  rename,
  setCondition,
  setDelay,
} from '../../src/api/editor';
import { previewCast } from '../../src/api/preview';
import { ARENA_CASTER_ID, ARENA_PRESETS, arenaCast, arenaNextRound, arenaReady, createArena, withSpell } from '../../src/api/arena';
import { ANCHOR_SNARE_OF_THE_LONG_FALL, BRINE_SURGE, EMBER_BOLT, LEAPING_STORM_LANCE, RIME_SHARD_OF_SPLINTERS, clause, link, priceIncantation } from '../../src/grammar';
import { applyStatus } from '../../src/tactics/statuses';
import { arena, only } from './helpers';

describe('editor model', () => {
  it('builds Rime Shard of Splinters glyph by glyph, arriving at the design spell', () => {
    let spell = blankIncantation();
    spell = placeGlyph(spell, [], { family: 'form', id: 'projectile' });
    spell = placeGlyph(spell, [], { family: 'source', id: 'frost' });
    spell = addLink(spell, []);
    spell = placeGlyph(spell, [0], { family: 'form', id: 'zone' });
    spell = placeGlyph(spell, [0], { family: 'source', id: 'frost' });
    spell = placeGlyph(spell, [0], { family: 'inflection', id: 'gentle' });
    spell = placeGlyph(spell, [0], { family: 'inflection', id: 'imprint' });
    spell = addLink(spell, []);
    spell = placeGlyph(spell, [1], { family: 'form', id: 'projectile' });
    spell = placeGlyph(spell, [1], { family: 'source', id: 'frost' });
    spell = placeGlyph(spell, [1], { family: 'behavior', id: 'split' });
    spell = placeGlyph(spell, [1], { family: 'behavior', id: 'pierce' });
    spell = setCondition(spell, [1], { kind: 'target_status', status: 'frozen', consume: true });
    spell = rename(spell, 'Rime Shard of Splinters');

    expect(spell).toEqual(RIME_SHARD_OF_SPLINTERS);
    expect(analyze(spell).validation.castable).toBe(true);
  });

  it('never mutates the spell it was given', () => {
    const before = structuredClone(EMBER_BOLT);
    placeGlyph(EMBER_BOLT, [], { family: 'behavior', id: 'bounce' });
    removeGlyph(EMBER_BOLT, [], { family: 'source', id: 'fire' });
    expect(EMBER_BOLT).toEqual(before);
  });

  it('replaces Forms, Sources and Triggers but adds Behaviors and Inflections', () => {
    let spell = placeGlyph(EMBER_BOLT, [], { family: 'source', id: 'frost' });
    expect(spell.primary.source).toBe('frost');
    spell = placeGlyph(spell, [], { family: 'behavior', id: 'bounce' });
    spell = placeGlyph(spell, [], { family: 'behavior', id: 'bounce' });
    expect(spell.primary.behaviors).toEqual(['bounce']);
    spell = removeGlyph(spell, [], { family: 'behavior', id: 'bounce' });
    expect(spell.primary.behaviors).toEqual([]);
  });

  it('adds, nests, reorders and removes linked clauses', () => {
    let spell = addLink(addLink(EMBER_BOLT, []), []);
    spell = placeGlyph(spell, [0], { family: 'source', id: 'water' });
    spell = placeGlyph(spell, [1], { family: 'source', id: 'stone' });
    spell = addLink(spell, [1]);
    expect(spell.links[1]!.links).toHaveLength(1);

    spell = moveLink(spell, [1], 0);
    expect(spell.links.map((l) => l.clause.source)).toEqual(['stone', 'water']);

    spell = removeLink(spell, [0, 0]);
    expect(spell.links[0]!.links).toHaveLength(0);
    spell = removeLink(spell, [1]);
    expect(spell.links).toHaveLength(1);
  });

  it('sets a delay when After Delay is chosen and clears it otherwise', () => {
    let spell = addLink(EMBER_BOLT, []);
    spell = placeGlyph(spell, [0], { family: 'trigger', id: 'after_delay' });
    expect(spell.links[0]!.delay).toBe(1);
    spell = setDelay(spell, [0], 3);
    expect(spell.links[0]!.delay).toBe(3);
    spell = placeGlyph(spell, [0], { family: 'trigger', id: 'on_death' });
    expect(spell.links[0]!.delay).toBeNull();
  });

  it('clears a blank name back to the generated one', () => {
    expect(rename(EMBER_BOLT, '   ').name).toBeNull();
    expect(analyze(rename(EMBER_BOLT, '   ')).name).toBe('Ember Bolt');
  });

  describe('drop previews', () => {
    it('shows the price difference and Paradox change before the drop', () => {
      const preview = previewDrop(EMBER_BOLT, [], { family: 'behavior', id: 'split' });
      expect(preview.allowed).toBe(true);
      expect(preview.diff).toEqual({ ap: 0, mana: 2, instability: 2, cooldown: 0 });
      expect(preview.paradoxBefore).toBe(0);
    });

    it('reports Paradox rising when a drop crosses Composure', () => {
      // Instability 9: Rime Shard without its ice clause, plus Potent.
      const nine = placeGlyph(removeLink(RIME_SHARD_OF_SPLINTERS, [0]), [], { family: 'inflection', id: 'potent' });
      const preview = previewDrop(nine, [0], { family: 'inflection', id: 'potent' });
      expect(preview.paradoxBefore).toBe(0);
      expect(preview.paradoxAfter).toBeGreaterThan(0);
    });

    it('refuses an incompatible Behavior with the reason', () => {
      const cone = placeGlyph(EMBER_BOLT, [], { family: 'form', id: 'cone' });
      const preview = previewDrop(cone, [], { family: 'behavior', id: 'bounce' });
      expect(preview.allowed).toBe(false);
      expect(preview.reason).toMatch(/Bounce/);
    });

    it('refuses a third Behavior and a primary-only Inflection on a link', () => {
      const two = placeGlyph(placeGlyph(EMBER_BOLT, [], { family: 'behavior', id: 'bounce' }), [], { family: 'behavior', id: 'pierce' });
      expect(previewDrop(two, [], { family: 'behavior', id: 'split' }).allowed).toBe(false);
      expect(previewDrop(addLink(EMBER_BOLT, []), [0], { family: 'inflection', id: 'swift' }).allowed).toBe(false);
    });

    it('does not count a drop that changes nothing as allowed', () => {
      expect(previewDrop(EMBER_BOLT, [], { family: 'source', id: 'fire' }).allowed).toBe(false);
    });
  });
});

describe('cast preview', () => {
  it('reports exactly what the cast will do, without changing the real battle', () => {
    const a = arena({ spells: [LEAPING_STORM_LANCE] });
    const foe = a.foe(4, 3);
    applyStatus(a.ctx, foe, 'wet');
    const snapshot = structuredClone(a.state);

    const preview = previewCast(a.state, a.me.id, 's0', { x: 6, y: 3 });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    expect(preview.units.find((u) => u.unit === foe.id)).toMatchObject({ damage: 9, statuses: ['shocked'], friendly: false });
    expect(preview.tiles.every((t) => t.certainty === 'certain')).toBe(true);
    expect(preview.paradox.chance).toBe(0);
    expect(a.state).toEqual(snapshot);
  });

  it('flags friendly casualties', () => {
    const a = arena({ spells: [EMBER_BOLT] });
    const ally = a.ally(3, 3);
    const preview = previewCast(a.state, a.me.id, 's0', { x: 6, y: 3 });
    expect(preview.ok && preview.units.find((u) => u.unit === ally.id)?.friendly).toBe(true);
  });

  it('marks a trap waiting to be sprung, and its tile, as conditional', () => {
    const a = arena({ spells: [{ name: null, primary: clause('trap', 'frost'), links: [] }] });
    const preview = previewCast(a.state, a.me.id, 's0', { x: 3, y: 3 });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.conditional[0]?.text).toMatch(/Waits to be sprung/);
    expect(preview.tiles.find((t) => t.at.x === 3 && t.at.y === 3)?.certainty).toBe('conditional');
  });

  it('notes a linked clause whose condition is not met right now', () => {
    const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS] });
    a.foe(4, 3);
    const preview = previewCast(a.state, a.me.id, 's0', { x: 4, y: 3 });
    expect(preview.ok && preview.conditional.map((c) => c.path)).toEqual([[1]]);
  });

  it('states Paradox odds and the outcome table when they apply', () => {
    const a = arena({ spells: [RIME_SHARD_OF_SPLINTERS] });
    a.foe(4, 3);
    const preview = previewCast(a.state, a.me.id, 's0', { x: 4, y: 3 });
    expect(preview.ok && preview.paradox).toEqual({
      chance: 0.1,
      outcomes: [
        { outcome: 'fizzle', share: 0.4 },
        { outcome: 'misfire', share: 0.3 },
        { outcome: 'surge', share: 0.2 },
        { outcome: 'wild', share: 0.1 },
      ],
    });
  });

  it('passes a rejection straight through', () => {
    const a = arena({ spells: [ANCHOR_SNARE_OF_THE_LONG_FALL] });
    expect(previewCast(a.state, a.me.id, 's0', { x: 3, y: 3 })).toEqual({ ok: false, reason: 'sealed' });
  });
});

describe('testing arena', () => {
  it('offers three presets, each with a dummy under its suggested target', () => {
    for (const preset of ARENA_PRESETS) {
      const state = createArena(preset.id, EMBER_BOLT);
      expect(state.units.find((u) => u.id === ARENA_CASTER_ID)?.team).toBe('player');
      expect(state.units.some((u) => u.x === preset.suggestedTarget.x && u.y === preset.suggestedTarget.y)).toBe(true);
    }
  });

  it('refills resources before each cast, so repeat tests never run dry', () => {
    let state = createArena('cluster', BRINE_SURGE);
    for (let i = 0; i < 5; i++) {
      const result = arenaCast(state, { x: 6, y: 4 });
      expect(only(result.events, 'cast.rejected')).toHaveLength(0);
      state = result.state;
    }
  });

  it('previews from the refilled state, so a spell on cooldown still previews in the arena', () => {
    const cast = arenaCast(createArena('frozen_target', LEAPING_STORM_LANCE), { x: 5, y: 4 });
    expect(cast.state.units[0]!.spells[0]!.cooldown).toBe(1);
    expect(previewCast(arenaReady(cast.state), ARENA_CASTER_ID, 's0', { x: 7, y: 4 }).ok).toBe(true);
  });

  it('never rolls Paradox, even for an over-Composure spell', () => {
    const result = arenaCast(createArena('frozen_target', RIME_SHARD_OF_SPLINTERS), { x: 5, y: 4 });
    expect(only(result.events, 'paradox.rolled')[0]?.outcome).toBe('none');
  });

  it('shows the frozen-target payoff and breaks the cast into step-through frames', () => {
    const result = arenaCast(createArena('frozen_target', RIME_SHARD_OF_SPLINTERS), { x: 5, y: 4 });
    const clausesInOrder = [...new Set(result.steps.map((f) => f.path.join('.') || 'primary'))];
    expect(clausesInOrder).toEqual(['primary', '0', '1']);
    expect(result.steps.filter((f) => f.path.length === 0 && f.step !== 'setup').map((f) => f.step)).toEqual(['strike', 'afflict', 'move', 'shape', 'settle', 'echo']);
    expect(result.steps.find((f) => f.path.join('.') === '1')?.generation).toBe(1);
    // Link 2 spends the Frozen in its own opening frame, not in link 1's echo.
    const consumedIn = result.steps.find((f) => f.events.some((e) => e.kind === 'status.removed' && e.reason === 'consumed'));
    expect(consumedIn).toMatchObject({ path: [1], step: 'setup' });
  });

  it('conducts through the wet line', () => {
    const result = arenaCast(createArena('wet_line', { name: null, primary: clause('projectile', 'lightning'), links: [] }), { x: 5, y: 4 });
    expect(only(result.events, 'conducted')[0]?.units.length).toBeGreaterThanOrEqual(2);
  });

  it('swaps the spell under test without resetting the board', () => {
    const cast = arenaCast(createArena('cluster', BRINE_SURGE), { x: 6, y: 4 });
    const swapped = withSpell(cast.state, EMBER_BOLT);
    expect(swapped.units).toHaveLength(cast.state.units.length);
    expect(swapped.board).toEqual(cast.state.board);
    expect(swapped.units[0]!.spells[0]!.incantation).toEqual(EMBER_BOLT);
  });

  it('advances a round so zones tick and delays fire', () => {
    const zone = { name: null, primary: clause('zone', 'fire'), links: [link('after_delay', clause('zone', 'water', [], ['gentle', 'imprint']), { delay: 1 })] };
    expect(priceIncantation(zone).mana).toBeGreaterThan(0);
    const cast = arenaCast(createArena('cluster', zone), { x: 6, y: 4 });
    const next = arenaNextRound(cast.state);
    expect(only(next.events, 'persistent.triggered').map((e) => e.persistent).sort()).toEqual(['delayed', 'zone']);
  });
});
