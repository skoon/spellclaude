import { describe, expect, it } from 'vitest';
import { spellId } from '../src/core/ids';
import { compileSpell, summarizeSpell } from '../src/spells/compiler';
import type { SpellDefinition } from '../src/spells/nodes';
import { burst, damage, applyStatus as statusEffect } from '../src/spells/effects';
import { spellRegistries } from '../src/content/registries';
import { TUNING } from '../src/content/tuning';
import { DEMO_SPELLS } from '../src/content/spells.demo';
import { buildSpellBook } from '../src/content/spellbook';

const base = (overrides: Partial<SpellDefinition> = {}): SpellDefinition => ({
  id: spellId('test_spell'),
  name: 'Test Spell',
  description: 'fixture',
  shape: { kind: 'projectile' },
  element: { kind: 'kinetic', potency: 1 },
  modifiers: [],
  infusions: [],
  sockets: 6,
  ...overrides,
});

const compile = (definition: SpellDefinition) => compileSpell(definition, spellRegistries);

describe('compiler arithmetic', () => {
  it('derives metadata from the shape alone for a bare spell', () => {
    const result = compile(base());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const shape = spellRegistries.shapes.require('projectile');
    const element = spellRegistries.elements.require('kinetic');
    expect(result.value.manaCost).toBe(Math.round(shape.baseMana * element.manaMult));
    expect(result.value.range).toBe(shape.baseRange);
    expect(result.value.apCost).toBe(shape.baseAp);
  });

  it('scales power with element potency', () => {
    const weak = compile(base({ element: { kind: 'kinetic', potency: 0.5 } }));
    const strong = compile(base({ element: { kind: 'kinetic', potency: 2 } }));
    expect(weak.ok && strong.ok).toBe(true);
    if (!weak.ok || !strong.ok) return;
    expect(strong.value.power).toBeGreaterThan(weak.value.power);
  });

  it('charges more entropy for a volatile element than a stable one', () => {
    const radiant = compile(base({ element: { kind: 'radiant', potency: 1 } }));
    const voidly = compile(base({ element: { kind: 'void', potency: 1 } }));
    expect(radiant.ok && voidly.ok).toBe(true);
    if (!radiant.ok || !voidly.ok) return;
    expect(voidly.value.entropy).toBeGreaterThan(radiant.value.entropy);
  });

  it('charges superlinearly for a wider fork', () => {
    const two = compile(base({ modifiers: [{ kind: 'fork', count: 2, afterTiles: 0 }] }));
    const four = compile(base({ modifiers: [{ kind: 'fork', count: 4, afterTiles: 0 }] }));
    const bare = compile(base());
    expect(two.ok && four.ok && bare.ok).toBe(true);
    if (!two.ok || !four.ok || !bare.ok) return;

    const firstStep = two.value.manaCost - bare.value.manaCost;
    const secondStep = four.value.manaCost - two.value.manaCost;
    expect(secondStep).toBeGreaterThan(firstStep);
  });

  it('escalates the cost of a repeated modifier', () => {
    const once = compile(base({ modifiers: [{ kind: 'bounce', count: 1 }] }));
    const twice = compile(
      base({ modifiers: [{ kind: 'bounce', count: 1 }, { kind: 'bounce', count: 1 }] }),
    );
    const bare = compile(base());
    expect(once.ok && twice.ok && bare.ok).toBe(true);
    if (!once.ok || !twice.ok || !bare.ok) return;

    const first = once.value.manaCost - bare.value.manaCost;
    const second = twice.value.manaCost - once.value.manaCost;
    expect(second).toBeGreaterThan(first);
    expect(second / first).toBeCloseTo(TUNING.modifierEscalation, 0);
  });

  it('treats a delay as a discount paid for in cooldown', () => {
    const instant = compile(base({ shape: { kind: 'remote_mine', armDelay: 0, triggerRadius: 1 } }));
    const delayed = compile(
      base({
        shape: { kind: 'remote_mine', armDelay: 0, triggerRadius: 1 },
        modifiers: [{ kind: 'delay', rounds: 2 }],
      }),
    );
    expect(instant.ok && delayed.ok).toBe(true);
    if (!instant.ok || !delayed.ok) return;
    expect(delayed.value.manaCost).toBeLessThan(instant.value.manaCost);
    expect(delayed.value.cooldown).toBeGreaterThan(instant.value.cooldown);
  });

  it('applies infusion trade-offs last, and in both directions', () => {
    const plain = compile(base());
    const efficient = compile(base({ infusions: [{ kind: 'efficient', magnitude: 1 }] }));
    const overcharged = compile(base({ infusions: [{ kind: 'overcharge', magnitude: 1 }] }));
    expect(plain.ok && efficient.ok && overcharged.ok).toBe(true);
    if (!plain.ok || !efficient.ok || !overcharged.ok) return;

    expect(efficient.value.manaCost).toBeLessThan(plain.value.manaCost);
    expect(efficient.value.cooldown).toBeGreaterThan(plain.value.cooldown);
    expect(overcharged.value.power).toBeGreaterThan(plain.value.power);
    expect(overcharged.value.entropy).toBeGreaterThan(plain.value.entropy);
  });

  it('turns friendly fire off via Safeguard', () => {
    const plain = compile(base());
    const safe = compile(base({ infusions: [{ kind: 'safeguard', magnitude: 1 }] }));
    expect(plain.ok && safe.ok).toBe(true);
    if (!plain.ok || !safe.ok) return;
    expect(plain.value.friendlyFire).toBe(true);
    expect(safe.value.friendlyFire).toBe(false);
  });

  it('extends range with Long Barrel', () => {
    const plain = compile(base());
    const long = compile(base({ infusions: [{ kind: 'long_barrel', magnitude: 2 }] }));
    expect(plain.ok && long.ok).toBe(true);
    if (!plain.ok || !long.ok) return;
    expect(long.value.range).toBe(plain.value.range + 6);
  });

  it('prices a trigger by the weight of its payload', () => {
    const small = compile(base({ modifiers: [{ kind: 'trigger', on: 'on_hit', effect: damage('kinetic', 4) }] }));
    const large = compile(base({ modifiers: [{ kind: 'trigger', on: 'on_hit', effect: burst('void', 3, 30) }] }));
    expect(small.ok && large.ok).toBe(true);
    if (!small.ok || !large.ok) return;
    expect(large.value.manaCost).toBeGreaterThan(small.value.manaCost);
  });

  it('discounts an on_kill trigger against an on_hit one', () => {
    const effect = statusEffect('burning', 3, 1);
    const onHit = compile(base({ modifiers: [{ kind: 'trigger', on: 'on_hit', effect }] }));
    const onKill = compile(base({ modifiers: [{ kind: 'trigger', on: 'on_kill', effect }] }));
    expect(onHit.ok && onKill.ok).toBe(true);
    if (!onHit.ok || !onKill.ok) return;
    expect(onKill.value.manaCost).toBeLessThan(onHit.value.manaCost);
  });
});

describe('cost breakdown', () => {
  it('records one line per node, in application order, ending at the final cost', () => {
    const result = compile(
      base({
        element: { kind: 'cryo', potency: 1 },
        modifiers: [{ kind: 'bounce', count: 2 }],
        infusions: [{ kind: 'long_barrel', magnitude: 1 }],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const sources = result.value.costBreakdown.map((line) => line.source);
    expect(sources).toEqual(['Projectile', 'Cryo', 'Bounce', 'Long Barrel']);
    expect(Math.round(result.value.costBreakdown.at(-1)!.mana)).toBe(result.value.manaCost);
  });
});

describe('validation', () => {
  it('rejects a modifier the shape structurally cannot take', () => {
    const result = compile(base({ shape: { kind: 'self_aura', radius: 2 }, modifiers: [{ kind: 'bounce', count: 2 }] }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error[0]!.code).toBe('incompatible_modifier');
    expect(result.error[0]!.modifierIndex).toBe(0);
  });

  it('rejects a matrix that overflows the focus socket budget', () => {
    const result = compile(
      base({
        sockets: 1,
        modifiers: [
          { kind: 'bounce', count: 1 },
          { kind: 'pierce', count: 1 },
          { kind: 'homing', strength: 1 },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.some((e) => e.code === 'socket_overflow')).toBe(true);
  });

  it('reports every problem at once rather than only the first', () => {
    const result = compile(
      base({
        sockets: 1,
        shape: { kind: 'burst', radius: 1 },
        modifiers: [
          { kind: 'bounce', count: 0 },
          { kind: 'fork', count: 1, afterTiles: 0 },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.length).toBeGreaterThan(2);
  });

  it('rejects nonsense parameters', () => {
    const cases: SpellDefinition[] = [
      base({ modifiers: [{ kind: 'fork', count: 1, afterTiles: 0 }] }),
      base({ modifiers: [{ kind: 'homing', strength: 0 }] }),
      base({ modifiers: [{ kind: 'homing', strength: 1.5 }] }),
      base({ modifiers: [{ kind: 'delay', rounds: 0 }] }),
      base({ modifiers: [{ kind: 'gravity_pull', radius: 0, distance: 1 }] }),
    ];
    for (const definition of cases) {
      const result = compile(definition);
      expect(result.ok, JSON.stringify(definition.modifiers)).toBe(false);
    }
  });

  it('caps chain links', () => {
    const result = compile(
      base({ shape: { kind: 'chain_arc', chains: TUNING.simulation.maxChainLinks + 5, chainRange: 3 } }),
    );
    expect(result.ok).toBe(false);
  });

  it('refuses a matrix past the hard entropy ceiling', () => {
    const result = compile(
      base({
        sockets: 30,
        element: { kind: 'void', potency: 1 },
        modifiers: [
          { kind: 'trigger', on: 'on_hit', effect: burst('void', 6, 90) },
          { kind: 'trigger', on: 'on_expire', effect: burst('void', 6, 90) },
        ],
        infusions: [
          { kind: 'overcharge', magnitude: 4 },
          { kind: 'volatile', magnitude: 4 },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error[0]!.code).toBe('entropy_ceiling');
  });
});

describe('content', () => {
  it('compiles every shipped spell', () => {
    expect(() => buildSpellBook(DEMO_SPELLS)).not.toThrow();
    expect(buildSpellBook(DEMO_SPELLS).size).toBe(DEMO_SPELLS.length);
  });

  it('throws loudly rather than silently dropping an uncompilable spell', () => {
    expect(() =>
      buildSpellBook([base({ shape: { kind: 'self_aura', radius: 1 }, modifiers: [{ kind: 'bounce', count: 1 }] })]),
    ).toThrow(/Failed to compile/);
  });

  it('summarises a spell in one readable line', () => {
    const compiled = compile(base({ modifiers: [{ kind: 'bounce', count: 2 }] }));
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(summarizeSpell(compiled.value)).toContain('bounce x2');
    expect(summarizeSpell(compiled.value)).toContain('mana');
  });
});
