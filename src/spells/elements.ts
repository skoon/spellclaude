/** Element identity only. Behaviour (multipliers, applied statuses, surfaces) lives in `content/elements.ts`. */

export type ElementKind = 'kinetic' | 'cryo' | 'pyro' | 'toxic' | 'voltage' | 'void' | 'radiant';

export const ELEMENT_KINDS: readonly ElementKind[] = [
  'kinetic',
  'cryo',
  'pyro',
  'toxic',
  'voltage',
  'void',
  'radiant',
];
