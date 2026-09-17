/** Status identity only, so low layers can reference statuses without importing the registry. */

export type StatusId =
  | 'burning'
  | 'chilled'
  | 'frozen'
  | 'wet'
  | 'oiled'
  | 'shocked'
  | 'stunned'
  | 'poisoned'
  | 'corroded'
  | 'void_marked'
  | 'blinded'
  | 'warded'
  | 'rooted';

export const STATUS_IDS: readonly StatusId[] = [
  'burning',
  'chilled',
  'frozen',
  'wet',
  'oiled',
  'shocked',
  'stunned',
  'poisoned',
  'corroded',
  'void_marked',
  'blinded',
  'warded',
  'rooted',
];
