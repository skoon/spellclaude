import type { Incantation } from './types';

/**
 * Starter templates (GAME_DESIGN.md §8.2): spells with placeholder slots.
 * Glyph *kinds* are specified; the player chooses the specific glyphs.
 */
export interface SpellTemplate {
  readonly id: string;
  readonly name: string;
  readonly teaches: string;
  readonly incantation: Incantation;
}

export const TEMPLATES: readonly SpellTemplate[] = [
  {
    id: 'bolt',
    name: 'Bolt',
    teaches: 'Sources — the same bolt behaves completely differently in fire, frost or water.',
    incantation: { name: null, primary: { form: 'projectile', source: null, behaviors: [], inflections: [] }, links: [] },
  },
  {
    id: 'barrier',
    name: 'Barrier',
    teaches: 'Defensive Forms and duration.',
    incantation: { name: null, primary: { form: 'wall', source: null, behaviors: [], inflections: ['enduring'] }, links: [] },
  },
  {
    id: 'snare',
    name: 'Snare',
    teaches: 'Placement — put it where an enemy has announced it will step.',
    incantation: { name: null, primary: { form: 'trap', source: null, behaviors: [], inflections: [] }, links: [] },
  },
  {
    id: 'shove',
    name: 'Shove',
    teaches: 'Displacement into walls, hazards and each other.',
    incantation: { name: null, primary: { form: 'wave', source: null, behaviors: [], inflections: ['forceful'] }, links: [] },
  },
  {
    id: 'setup_payoff',
    name: 'Setup & Payoff',
    teaches: 'Linked clauses and conditions.',
    incantation: {
      name: null,
      primary: { form: 'projectile', source: null, behaviors: [], inflections: [] },
      links: [
        {
          trigger: 'on_impact',
          delay: null,
          condition: { kind: 'target_status', status: 'wet', consume: true },
          clause: { form: null, source: null, behaviors: [], inflections: [] },
          links: [],
        },
      ],
    },
  },
];
