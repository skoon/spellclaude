/**
 * Sprites for the painted board. The game draws the illuminated-woodcut set,
 * rendered by `art/styles` (`npm run art:styles`) into `public/art/styles`.
 * `?sprites=<set>` swaps in another: the other takes from the same renderer,
 * or `original`, the first pixel art (`art/board.px.js`). The renderer falls
 * back to its vector drawing for anything missing, so a board draws before
 * (or without) them.
 */

export type Sprites = ReadonlyMap<string, CanvasImageSource>;

/** Every sprite the board draws; each set draws all of them. */
export const SPRITE_NAMES: readonly string[] = [
  'floor_1', 'floor_2', 'floor_3', 'floor_1_dark', 'floor_2_dark', 'floor_3_dark', 'floor_high', 'floor_high_dark',
  'wall', 'wall_dark', 'shelf', 'crate', 'lever', 'lever_used', 'brazier', 'brazier_used',
  'puddle', 'ice', 'flames', 'charged', 'rubble', 'oil', 'ink', 'grate', 'curtain', 'chasm',
  'apostate', 'inkling', 'tide_acolyte', 'archivist_sentinel', 'bound_tome', 'drowned_lexicon', 'reliquary', 'dummy',
];

export interface SpriteSet {
  /** Where its PNGs are, relative to the page: the game may be served from a subfolder. */
  readonly base: string;
  /** Draw smoothed: painted sets. Pixel sets stay crisp. */
  readonly smooth: boolean;
}

export const SPRITE_SETS: Readonly<Record<string, SpriteSet>> = {
  woodcut: { base: 'art/styles/woodcut/', smooth: true },
  original: { base: 'art/sprites/', smooth: false },
  cute: { base: 'art/styles/cute/', smooth: false },
  gothic: { base: 'art/styles/gothic/', smooth: false },
  snes: { base: 'art/styles/snes/', smooth: false },
  realistic: { base: 'art/styles/realistic/', smooth: true },
};

export const DEFAULT_SET = 'woodcut';

/** The sprite set a page address asks for, or the game's own. An unknown name is reported and ignored. */
export function chosenSet(search: string): string {
  const id = new URLSearchParams(search).get('sprites');
  if (!id) return DEFAULT_SET;
  if (!(id in SPRITE_SETS)) {
    console.error(`No sprite set '${id}'. Known sets: ${Object.keys(SPRITE_SETS).join(', ')}.`);
    return DEFAULT_SET;
  }
  return id;
}

export function spritePath(name: string, set: string): string {
  const found = SPRITE_SETS[set];
  if (!found) throw new Error(`No sprite set '${set}'`);
  return `${found.base}${name}.png`;
}

const loading = new Map<string, Promise<Sprites>>();

/** Load every sprite once per page and set; ones that fail to load are left out. */
export function loadSprites(set: string = DEFAULT_SET): Promise<Sprites> {
  const cached = loading.get(set);
  if (cached) return cached;
  const load = Promise.all(
    SPRITE_NAMES.map(
      (name) =>
        new Promise<[string, HTMLImageElement] | null>((resolve) => {
          const image = new Image();
          image.onload = () => resolve([name, image]);
          image.onerror = () => resolve(null);
          image.src = spritePath(name, set);
        }),
    ),
  ).then((loaded) => new Map(loaded.filter((entry) => entry !== null)));
  loading.set(set, load);
  return load;
}

/** A unit's sprite name: its name in snake case; the Testing Arena's "You" is the Apostate, and every dummy ("Frozen dummy"…) is a dummy. */
export const unitSprite = (name: string): string =>
  name === 'You' ? 'apostate' : /dummy$/i.test(name) ? 'dummy' : name.toLowerCase().replace(/ /g, '_');
