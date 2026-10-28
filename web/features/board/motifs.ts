/**
 * Which pattern each terrain and Source wears (GAME_DESIGN.md §5.2). Shared by
 * the canvas board and the SVG legend swatches, so the two always agree.
 */

export type PatternId = 'ripple' | 'crosshatch' | 'triangles' | 'zigzag' | 'blocks' | 'sheen' | 'dots' | 'grid' | 'bars' | 'hatch' | 'waves' | 'chevrons';

const GROUND_PATTERN: Readonly<Record<string, PatternId>> = {
  puddle: 'ripple',
  ice: 'crosshatch',
  flames: 'triangles',
  charged: 'zigzag',
  rubble: 'blocks',
  oil: 'sheen',
  ink: 'dots',
  grate: 'grid',
  curtain: 'bars',
};

const AIR_PATTERN: Readonly<Record<string, PatternId>> = { smoke: 'hatch', steam: 'waves', gust: 'chevrons' };

const SOURCE_PATTERN: Readonly<Record<string, PatternId>> = {
  fire: 'triangles',
  frost: 'crosshatch',
  lightning: 'zigzag',
  stone: 'blocks',
  wind: 'chevrons',
  water: 'ripple',
};

export const groundPattern = (kind: string): PatternId => GROUND_PATTERN[kind] ?? 'dots';
export const airPattern = (kind: string): PatternId => AIR_PATTERN[kind] ?? 'hatch';
export const sourcePattern = (source: string): PatternId => SOURCE_PATTERN[source] ?? 'dots';

/** The design token each ground terrain is tinted with: its Source's colour; slicks borrow a Lost Source's. */
const GROUND_TOKEN: Readonly<Record<string, string>> = {
  puddle: '--src-water',
  ice: '--src-frost',
  flames: '--src-fire',
  charged: '--src-lightning',
  rubble: '--src-stone',
  oil: '--src-time',
  ink: '--src-shadow',
  curtain: '--rubric',
};

export const groundToken = (kind: string): string => GROUND_TOKEN[kind] ?? '--ink-faint';
