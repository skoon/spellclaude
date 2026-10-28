import { SLICE_SPELLS, beginReadingRoom, encounterAct, type Clause, type Incantation, type LinkedClause } from '@engine/api';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Battle } from '@/features/battle/Battle';
import { FORM_SHAPES, Sigil, linkedClauses, notchX, sigilLabel } from '@/features/sigil/Sigil';

const clause = (partial: Partial<Clause>): Clause => ({ form: 'projectile', source: 'fire', behaviors: [], inflections: [], ...partial });
const link = (partial: Partial<Clause>, links: LinkedClause[] = []): LinkedClause => ({ trigger: 'on_impact', delay: null, condition: null, clause: clause(partial), links });
const spell = (primary: Partial<Clause>, links: LinkedClause[] = []): Incantation => ({ name: null, primary: clause(primary), links });

function draw(incantation: Incantation, labelled = false) {
  const { container } = render(<Sigil spell={incantation} labelled={labelled} />);
  const svg = container.querySelector('svg')!;
  const part = (name: string) => [...svg.querySelectorAll(`[data-part="${name}"]`)];
  return { svg, part };
}

describe('Sigil', () => {
  it('rings the spell in the shape of its Form', () => {
    for (const form of Object.keys(FORM_SHAPES) as (keyof typeof FORM_SHAPES)[]) {
      const [ring] = draw(spell({ form })).part('ring');
      expect(ring).toHaveAttribute('d', FORM_SHAPES[form]);
      expect(ring).not.toHaveAttribute('stroke-dasharray');
    }
    expect(new Set(Object.values(FORM_SHAPES)).size).toBe(Object.keys(FORM_SHAPES).length);
  });

  it('fills it with its Source’s colour and pattern', () => {
    const { svg, part } = draw(spell({ source: 'water' }));
    const [fill] = part('source');
    expect(fill).toHaveAttribute('data-pattern', 'ripple');
    const id = fill!.getAttribute('fill')!.match(/^url\(#(.+)\)$/)![1]!;
    expect(svg.querySelector(`pattern[id="${id}"]`)).not.toBeNull();
    expect(svg.querySelector('path')).toHaveAttribute('fill', 'var(--src-water)');
  });

  it('notches each Behavior in its own place, whatever order the spell lists them', () => {
    const notches = (behaviors: Clause['behaviors']) => draw(spell({ behaviors })).part('notch').map((n) => [n.getAttribute('data-behavior'), Number(n.getAttribute('x'))]);
    const both = notches(['split', 'pierce']);
    expect(both).toHaveLength(2);
    expect(Object.fromEntries(both)).toEqual(Object.fromEntries(notches(['pierce', 'split'])));
    expect(Object.fromEntries(both)).toEqual({ split: notchX('split') - 1.25, pierce: notchX('pierce') - 1.25 });
    expect(notchX('split')).not.toBe(notchX('pierce'));
    expect(notches([])).toEqual([]);
  });

  it('sets a satellite per linked clause, nested ones included, in the linked clause’s Source', () => {
    const incantation = spell({}, [link({ source: 'frost' }, [link({ source: 'lightning' })]), link({ source: null })]);
    const satellites = draw(incantation).part('satellite');
    expect(satellites.map((s) => s.getAttribute('fill'))).toEqual(['var(--src-frost)', 'var(--src-lightning)', 'var(--surface-sunk)']);
    expect(linkedClauses(incantation.links).map((l) => l.clause.source)).toEqual(['frost', 'lightning', null]);
  });

  it('draws an unfinished spell with a broken ring and no Source fill', () => {
    const { part, svg } = draw(spell({ form: null, source: null }));
    expect(part('ring')[0]).toHaveAttribute('stroke-dasharray', '4 3');
    expect(part('source')).toEqual([]);
    expect(svg.querySelector('pattern')).toBeNull();
  });

  it('draws the same spell the same way, and different spells differently', () => {
    const markup = (incantation: Incantation) => draw(incantation).svg.innerHTML.replace(/p[a-zA-Z0-9]+-/g, 'P-');
    const rime = SLICE_SPELLS[4]!;
    expect(markup(rime)).toBe(markup(structuredClone(rime)));
    expect(markup(rime)).not.toBe(markup({ ...rime, links: rime.links.slice(1) }));
    expect(markup(rime)).not.toBe(markup({ ...rime, primary: { ...rime.primary, behaviors: ['pierce'] } }));
  });

  it('is decorative beside a spell’s name, and says what it shows when it stands alone', () => {
    expect(draw(spell({})).svg).toHaveAttribute('aria-hidden', 'true');
    const rime = SLICE_SPELLS[4]!;
    const { svg } = draw(rime, true);
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg).toHaveAccessibleName('Sigil: Projectile of Frost, with 2 linked clauses.');
  });
});

describe('sigilLabel', () => {
  it('names Form, Source, Behaviors and linked clauses', () => {
    expect(sigilLabel(spell({ behaviors: ['bounce', 'pierce'] }, [link({})]))).toBe('Sigil: Projectile of Fire, notched for Bounce and Pierce, with 1 linked clause.');
    expect(sigilLabel(spell({ form: 'wall', source: 'stone' }))).toBe('Sigil: Wall of Stone.');
    expect(sigilLabel(spell({ form: null, source: null }))).toBe('Sigil: No Form of no Source.');
  });
});

describe('Sigils in battle', () => {
  it('marks every spell button without changing its name', () => {
    render(<Battle start={beginReadingRoom(SLICE_SPELLS)} act={encounterAct} eyebrow="Practice" />);
    const buttons = within(screen.getByRole('list', { name: 'Grimoire' })).getAllByRole('button');
    expect(buttons).toHaveLength(SLICE_SPELLS.length);
    for (const button of buttons) expect(button.querySelector('svg[aria-hidden="true"] [data-part="ring"]')).not.toBeNull();
    expect(buttons[0]).toHaveAccessibleName(/^1 Ember Bolt/);
  });
});
