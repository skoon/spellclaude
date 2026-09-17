import { describe, expect, it } from 'vitest';
import {
  APOSTATE,
  BEHAVIORS,
  COMPATIBILITY,
  DESIGN_SPELLS,
  FORMS,
  INFLECTIONS,
  RIME_SHARD_OF_SPLINTERS,
  SLICE_SPELLS,
  SOURCES,
  TEMPLATES,
  TRIGGERS,
  clause,
  clauseStats,
  describeIncantation,
  diffPrices,
  generateName,
  link,
  lintIncantation,
  paradoxChance,
  priceIncantation,
  validateIncantation,
  walkLinks,
  type Incantation,
} from '../../src/grammar';

const spell = (primary: Incantation['primary'], links: Incantation['links'] = []): Incantation => ({
  name: null,
  primary,
  links,
});

describe('catalog', () => {
  it('holds the full grammar: 12 Sources, 10 Forms, 9 Behaviors, 6 Triggers, 12 Inflections', () => {
    expect(Object.keys(SOURCES)).toHaveLength(12);
    expect(Object.keys(FORMS)).toHaveLength(10);
    expect(Object.keys(BEHAVIORS)).toHaveLength(9);
    expect(Object.keys(TRIGGERS)).toHaveLength(6);
    expect(Object.keys(INFLECTIONS)).toHaveLength(12);
  });

  it('marks exactly the six Common Sources as found in play from the start', () => {
    const common = Object.values(SOURCES).filter((s) => !s.lost).map((s) => s.id);
    expect(common.sort()).toEqual(['fire', 'frost', 'lightning', 'stone', 'water', 'wind']);
  });

  it('gives only Life, Shadow and Time a boon', () => {
    const withBoon = Object.values(SOURCES).filter((s) => s.boon).map((s) => s.id);
    expect(withBoon.sort()).toEqual(['life', 'shadow', 'time']);
  });

  it('has a compatibility cell for every Form and Behavior', () => {
    for (const form of Object.keys(FORMS)) {
      for (const behavior of Object.keys(BEHAVIORS)) {
        expect(COMPATIBILITY[form as keyof typeof COMPATIBILITY][behavior as keyof typeof BEHAVIORS]).toMatch(/yes|no|inherent/);
      }
    }
  });
});

describe('pricing: the ten design spells', () => {
  for (const design of DESIGN_SPELLS) {
    it(`${design.incantation.name} costs exactly what GAME_DESIGN.md §6 says`, () => {
      const price = priceIncantation(design.incantation);
      expect({ ap: price.ap, mana: price.mana, instability: price.instability, cooldown: price.cooldown }).toEqual(design.documented);
    });

    it(`${design.incantation.name} is a legal incantation`, () => {
      expect(validateIncantation(design.incantation).errors).toEqual([]);
    });
  }

  it('makes the five slice spells fully castable, and seals the rest', () => {
    for (const incantation of SLICE_SPELLS) {
      expect(validateIncantation(incantation).castable, incantation.name ?? '').toBe(true);
    }
    const sealed = DESIGN_SPELLS.filter((d) => !validateIncantation(d.incantation).castable).map((d) => d.key);
    expect(sealed).toHaveLength(5);
  });
});

describe('pricing rules', () => {
  it('adds every chip as its own row, and the rows sum to the totals', () => {
    const price = priceIncantation(RIME_SHARD_OF_SPLINTERS);
    const mana = price.rows.reduce((sum, row) => sum + row.mana, 0);
    const instability = price.rows.reduce((sum, row) => sum + row.instability, 0);
    expect(mana).toBe(price.mana);
    expect(instability).toBe(price.instability);
  });

  it('halves a conditional linked clause, rounding up, as a named row', () => {
    const unconditional = priceIncantation(
      spell(clause('projectile', 'fire'), [link('on_impact', clause('projectile', 'frost', ['split']))]),
    );
    const conditional = priceIncantation(
      spell(clause('projectile', 'fire'), [
        link('on_impact', clause('projectile', 'frost', ['split']), { condition: { kind: 'target_below_half' } }),
      ]),
    );
    // Link body: projectile 2 + frost 0 + split 2 = 4 → 2.
    expect(unconditional.mana - conditional.mana).toBe(2);
    expect(conditional.rows.some((row) => row.label === 'Conditional (half mana)')).toBe(true);
  });

  it('charges a link tax of 1 instability, and 2 when nested', () => {
    const nested = spell(clause('projectile', 'fire'), [
      link('on_impact', clause('projectile', 'fire'), { links: [link('on_impact', clause('projectile', 'fire'))] }),
    ]);
    const taxes = priceIncantation(nested)
      .rows.filter((row) => row.family === 'adjustment' && row.label.includes('ink'))
      .map((row) => row.instability);
    expect(taxes).toEqual([1, 2]);
  });

  it('never lets a spell cost less than 1 mana', () => {
    const cheap = spell(clause('trap', 'water', [], ['efficient', 'gentle']));
    expect(priceIncantation(cheap).mana).toBe(1);
  });

  it('takes cooldown from the slowest Form, plus Chain, Expand and Efficient', () => {
    expect(priceIncantation(spell(clause('projectile', 'fire'))).cooldown).toBe(0);
    expect(priceIncantation(spell(clause('projectile', 'fire', ['chain']))).cooldown).toBe(1);
    expect(priceIncantation(spell(clause('projectile', 'fire', ['chain'], ['efficient']))).cooldown).toBe(2);
    expect(
      priceIncantation(spell(clause('projectile', 'fire'), [link('on_impact', clause('zone', 'fire'))])).cooldown,
    ).toBe(1);
  });

  it('only lets Swift reduce AP, and never below 1', () => {
    expect(priceIncantation(spell(clause('beam', 'fire', [], ['swift']))).ap).toBe(1);
    expect(priceIncantation(spell(clause('projectile', 'fire', [], ['swift']))).ap).toBe(1);
    expect(priceIncantation(spell(clause('summon', 'fire'))).ap).toBe(3);
  });

  it('reports the difference a single change makes', () => {
    const before = priceIncantation(spell(clause('projectile', 'fire')));
    const after = priceIncantation(spell(clause('projectile', 'fire', ['split'])));
    expect(diffPrices(before, after)).toEqual({ ap: 0, mana: 2, instability: 2, cooldown: 0 });
  });
});

describe('validation', () => {
  it('reports an empty template as incomplete, not as a crash', () => {
    const result = validateIncantation(TEMPLATES[0]!.incantation);
    expect(result.castable).toBe(false);
    expect(result.errors.map((e) => e.code)).toEqual(['incomplete']);
  });

  it('rejects a Behavior the Form cannot use, with a reason', () => {
    const result = validateIncantation(spell(clause('cone', 'fire', ['bounce'])));
    expect(result.errors[0]?.code).toBe('incompatible_behavior');
    expect(result.errors[0]?.message.length).toBeGreaterThan(10);
  });

  it('rejects a Behavior a Form already has built in', () => {
    const result = validateIncantation(spell(clause('beam', 'fire', ['pierce'])));
    expect(result.errors[0]?.message).toMatch(/already/);
  });

  it('enforces clause limits and duplicate rules', () => {
    const crowded = validateIncantation(
      spell(clause('projectile', 'fire', ['bounce', 'pierce', 'split'], ['far', 'wide', 'potent', 'imprint'])),
    );
    expect(crowded.errors.map((e) => e.code)).toEqual(expect.arrayContaining(['too_many_behaviors', 'too_many_inflections']));

    const dupes = validateIncantation(spell(clause('projectile', 'fire', ['bounce', 'bounce'])));
    expect(dupes.errors.map((e) => e.code)).toContain('duplicate_glyph');
  });

  it('allows three linked clauses and two levels of nesting, and no more', () => {
    const bolt = () => clause('projectile', 'fire');
    const three = spell(bolt(), [link('on_impact', bolt()), link('on_impact', bolt()), link('on_impact', bolt())]);
    expect(validateIncantation(three).errors).toEqual([]);

    const four = spell(bolt(), [...three.links, link('on_impact', bolt())]);
    expect(validateIncantation(four).errors.map((e) => e.code)).toContain('too_many_links');

    const deep = spell(bolt(), [
      link('on_impact', bolt(), { links: [link('on_impact', bolt(), { links: [link('on_impact', bolt())] })] }),
    ]);
    expect(validateIncantation(deep).errors.map((e) => e.code)).toContain('too_deep');
  });

  it('enforces Trigger requirements', () => {
    const windMovement = spell(clause('projectile', 'wind'), [link('on_movement', clause('projectile', 'fire'))]);
    expect(validateIncantation(windMovement).errors[0]?.code).toBe('trigger_requirement');

    const gentleDeath = spell(clause('projectile', 'fire', [], ['gentle']), [link('on_death', clause('projectile', 'fire'))]);
    expect(validateIncantation(gentleDeath).errors[0]?.code).toBe('trigger_requirement');

    const summonDeath = spell(clause('summon', 'life'), [link('on_death', clause('beam', 'light'))]);
    expect(validateIncantation(summonDeath).errors).toEqual([]);

    const noDelay = spell(clause('trap', 'fire'), [link('after_delay', clause('zone', 'fire'))]);
    expect(validateIncantation(noDelay).errors[0]?.code).toBe('bad_delay');
  });

  it('keeps casting-style Inflections on the primary clause', () => {
    const result = validateIncantation(spell(clause('projectile', 'fire'), [link('on_impact', clause('projectile', 'fire', [], ['swift']))]));
    expect(result.errors[0]?.code).toBe('primary_only');
  });

  it('reports every problem at once', () => {
    const result = validateIncantation({
      name: null,
      primary: { form: 'cone', source: null, behaviors: ['bounce', 'bounce'], inflections: [] },
      links: [{ trigger: null, delay: null, condition: null, clause: { form: null, source: 'fire', behaviors: [], inflections: [] }, links: [] }],
    });
    expect(result.errors.length).toBeGreaterThanOrEqual(5);
  });

  it('seals legal glyphs the slice cannot resolve rather than rejecting them', () => {
    const result = validateIncantation(spell(clause('projectile', 'gravity', ['orbit'])));
    expect(result.errors).toEqual([]);
    expect(result.sealed.map((s) => s.label)).toEqual(['Gravity', 'Orbit']);
    expect(result.castable).toBe(false);
  });

  it('seals a legal pairing whose simulation is deferred', () => {
    const result = validateIncantation(spell(clause('wave', 'wind', ['bounce'])));
    expect(result.errors).toEqual([]);
    expect(result.sealed[0]?.label).toBe('Bounce on Wave');
  });
});

describe('clause stats', () => {
  it('combines Form, Source and Inflections into the numbers that reach the board', () => {
    expect(clauseStats(clause('projectile', 'fire')).potency).toBe(7);
    expect(clauseStats(clause('beam', 'lightning', [], ['potent', 'wide'])).potency).toBe(10);
    expect(clauseStats(clause('beam', 'lightning', [], ['wide'])).length).toBe(6);
    expect(clauseStats(clause('zone', 'fire', [], ['wide'])).radius).toBe(2);
    expect(clauseStats(clause('wave', 'water')).potency).toBe(0);
    expect(clauseStats(clause('projectile', 'fire', [], ['far'])).reach).toBe(8);
  });

  it('does not let Wind stack its push onto a Form that already pushes', () => {
    expect(clauseStats(clause('wave', 'wind')).push).toBe(1);
    expect(clauseStats(clause('projectile', 'wind')).push).toBe(1);
    expect(clauseStats(clause('wave', 'wind', [], ['forceful'])).push).toBe(2);
  });

  it('adds +3 for a consumed condition, and zeroes Gentle clauses', () => {
    expect(clauseStats(clause('projectile', 'frost'), { consumed: true }).potency).toBe(9);
    expect(clauseStats(clause('projectile', 'fire', [], ['gentle', 'potent'])).potency).toBe(0);
  });
});

describe('descriptions', () => {
  it('describes the slice spells in plain sentences with the real numbers', () => {
    expect(describeIncantation(SLICE_SPELLS[0]!).text).toBe(
      'Hurl a mote of flame at a tile up to 6 tiles away. The first unit struck takes 7 fire damage and begins Burning.',
    );
    expect(describeIncantation(RIME_SHARD_OF_SPLINTERS).text).toContain(
      'On impact, if the target was already Frozen (consuming it): hurl a shard of frost onward from there. The first unit struck takes 9 frost damage',
    );
  });

  it('produces one described clause per clause, in written order', () => {
    const described = describeIncantation(RIME_SHARD_OF_SPLINTERS);
    expect(described.clauses.map((c) => c.path)).toEqual([[], [0], [1]]);
    expect(walkLinks(RIME_SHARD_OF_SPLINTERS)).toHaveLength(2);
  });

  it('names who a reactive clause is aimed at', () => {
    const aegis = DESIGN_SPELLS.find((d) => d.key === 'flint_aegis_of_retort')!.incantation;
    expect(describeIncantation(aegis).text).toContain('The first time each round you take damage: breathe a 3-tile cone of stone at the attacker');
  });

  it('describes a half-written spell without crashing', () => {
    expect(describeIncantation(TEMPLATES[4]!.incantation).text).toMatch(/choose/);
  });

  it('describes every design spell', () => {
    for (const design of DESIGN_SPELLS) {
      const text = describeIncantation(design.incantation).text;
      expect(text, design.key).not.toMatch(/undefined|NaN|null/);
      expect(text.length, design.key).toBeGreaterThan(40);
    }
  });
});

describe('names', () => {
  it('builds names from the components', () => {
    expect(generateName(spell(clause('projectile', 'fire')))).toBe('Ember Bolt');
    expect(generateName(spell(clause('projectile', 'frost')))).toBe('Rime Shard');
    expect(generateName(spell(clause('beam', 'lightning', ['chain'])))).toBe('Leaping Storm Lance');
    expect(generateName(RIME_SHARD_OF_SPLINTERS)).toBe('Rime Shard of Splinters');
    expect(generateName(DESIGN_SPELLS[4]!.incantation)).toBe('Flint Aegis of Retort');
  });

  it('calls an unfinished spell unwritten', () => {
    expect(generateName(TEMPLATES[0]!.incantation)).toBe('Unwritten Spell');
  });
});

describe('lint', () => {
  it('warns that Rime Shard carries Paradox from zero Flux, and says what to cut', () => {
    const notes = lintIncantation(RIME_SHARD_OF_SPLINTERS);
    const paradox = notes.find((n) => n.message.includes('Paradox'));
    expect(paradox?.message).toContain('10% Paradox');
    expect(paradox?.message).toContain('Removing linked clause 1 brings instability to 7');
  });

  it('explains the condition snapshot rule on on-impact status conditions', () => {
    expect(lintIncantation(RIME_SHARD_OF_SPLINTERS).some((n) => n.message.includes('instant before the hit'))).toBe(true);
  });

  it('warns about friendly fire only for shapes that can double back', () => {
    expect(lintIncantation(spell(clause('projectile', 'fire')))).toEqual([]);
    expect(lintIncantation(spell(clause('beam', 'fire')))).toEqual([]);
    expect(lintIncantation(spell(clause('projectile', 'fire', ['bounce']))).map((n) => n.severity)).toEqual(['warning']);
    expect(lintIncantation(spell(clause('projectile', 'fire', ['bounce'], ['selective'])))).toEqual([]);
  });

  it('flags pointless combinations', () => {
    expect(lintIncantation(spell(clause('cone', 'fire', [], ['gentle', 'potent']))).some((n) => n.message.includes('Potent does nothing'))).toBe(true);
  });
});

describe('paradox odds', () => {
  it('is zero at or under Composure and 10% per point above, capped at 80%', () => {
    expect(paradoxChance(APOSTATE.composure)).toBe(0);
    expect(paradoxChance(APOSTATE.composure + 1)).toBe(0.1);
    expect(paradoxChance(APOSTATE.composure + 3)).toBe(0.3);
    expect(paradoxChance(APOSTATE.composure + 40)).toBe(0.8);
  });
});
