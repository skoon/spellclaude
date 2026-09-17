import type { SpellRegistries } from '../spells/registries';
import { shapeRegistry } from './shapes';
import { elementRegistry } from './elements';
import { modifierRegistry } from './modifiers';
import { infusionRegistry } from './infusions';

export const spellRegistries: SpellRegistries = {
  shapes: shapeRegistry,
  elements: elementRegistry,
  modifiers: modifierRegistry,
  infusions: infusionRegistry,
};
