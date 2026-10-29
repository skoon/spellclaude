/**
 * Pixel-art sprites for the painted board, drawn in `art/board.px.js` and
 * built into `public/art/sprites`. The renderer falls back to its vector
 * drawing for anything missing, so a board draws before (or without) them.
 */

export type Sprites = ReadonlyMap<string, CanvasImageSource>;

const NAMES = [
  'floor_1', 'floor_2', 'floor_3', 'floor_1_dark', 'floor_2_dark', 'floor_3_dark', 'floor_high', 'floor_high_dark',
  'wall', 'wall_dark', 'shelf', 'crate', 'lever', 'lever_used', 'brazier', 'brazier_used',
  'puddle', 'ice', 'flames', 'charged', 'rubble', 'oil', 'ink', 'grate', 'curtain', 'chasm',
  'apostate', 'inkling', 'tide_acolyte', 'archivist_sentinel', 'bound_tome', 'drowned_lexicon', 'reliquary', 'dummy',
];

let loading: Promise<Sprites> | null = null;

/** Load every sprite once per page; ones that fail to load are left out. */
export function loadSprites(): Promise<Sprites> {
  loading ??= Promise.all(
    NAMES.map(
      (name) =>
        new Promise<[string, HTMLImageElement] | null>((resolve) => {
          const image = new Image();
          image.onload = () => resolve([name, image]);
          image.onerror = () => resolve(null);
          image.src = `/art/sprites/${name}.png`;
        }),
    ),
  ).then((loaded) => new Map(loaded.filter((entry) => entry !== null)));
  return loading;
}

/** A unit's sprite name: its name in snake case; the Testing Arena's "You" is the Apostate, and every dummy ("Frozen dummy"…) is a dummy. */
export const unitSprite = (name: string): string =>
  name === 'You' ? 'apostate' : /dummy$/i.test(name) ? 'dummy' : name.toLowerCase().replace(/ /g, '_');
