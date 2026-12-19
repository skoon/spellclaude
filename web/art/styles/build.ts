import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cast from './cast';
import type { Kit } from './cast';
import { nightOf } from './colour';
import { reviewPage } from './page';
import { encodePng } from './png';
import { recolour, render, toBytes, type Look, type Part, type Sprite } from './sculpt';
import { STYLES, type Style } from './styles';

/**
 * Renders every style's sprites into public/art/styles/<style>/<name>.png.
 * and the review page public/art/styles/index.html. From the repo root:
 *   npm run art:styles                      every style
 *   npm run art:styles -- --style gothic    one style
 *   npm run art:styles -- --sheet out.png   also a contact sheet, enlarged, for review outside the browser
 */

type Kind = 'unit' | 'tile' | 'ground';

interface Entry {
  readonly name: string;
  readonly kind: Kind;
  readonly draw: (k: Kit) => Part[];
  /** Also write a `_dark` version for the dark theme. */
  readonly night?: boolean;
}

export const ENTRIES: readonly Entry[] = [
  { name: 'apostate', kind: 'unit', draw: cast.apostate },
  { name: 'inkling', kind: 'unit', draw: cast.inkling },
  { name: 'tide_acolyte', kind: 'unit', draw: cast.tideAcolyte },
  { name: 'archivist_sentinel', kind: 'unit', draw: cast.archivistSentinel },
  { name: 'bound_tome', kind: 'unit', draw: cast.boundTome },
  { name: 'drowned_lexicon', kind: 'unit', draw: cast.drownedLexicon },
  { name: 'reliquary', kind: 'unit', draw: cast.reliquary },
  { name: 'dummy', kind: 'unit', draw: cast.dummy },
  { name: 'brazier', kind: 'unit', draw: (k) => cast.brazier(k, true) },
  { name: 'brazier_used', kind: 'unit', draw: (k) => cast.brazier(k, false) },
  { name: 'lever', kind: 'unit', draw: (k) => cast.lever(k, false) },
  { name: 'lever_used', kind: 'unit', draw: (k) => cast.lever(k, true) },
  { name: 'floor_1', kind: 'tile', draw: (k) => cast.floor(k, 1), night: true },
  { name: 'floor_2', kind: 'tile', draw: (k) => cast.floor(k, 2), night: true },
  { name: 'floor_3', kind: 'tile', draw: (k) => cast.floor(k, 3), night: true },
  { name: 'floor_high', kind: 'tile', draw: cast.floorHigh, night: true },
  { name: 'wall', kind: 'tile', draw: cast.wall, night: true },
  { name: 'crate', kind: 'tile', draw: cast.crate },
  { name: 'shelf', kind: 'tile', draw: cast.shelf },
  { name: 'flames', kind: 'ground', draw: cast.flames },
  { name: 'puddle', kind: 'ground', draw: cast.puddle },
  { name: 'ice', kind: 'ground', draw: cast.ice },
  { name: 'charged', kind: 'ground', draw: cast.charged },
  { name: 'rubble', kind: 'ground', draw: cast.rubble },
  { name: 'oil', kind: 'ground', draw: cast.oil },
  { name: 'ink', kind: 'ground', draw: cast.inkPool },
  { name: 'grate', kind: 'ground', draw: cast.grate },
  { name: 'curtain', kind: 'ground', draw: cast.curtain },
  { name: 'chasm', kind: 'tile', draw: cast.chasm },
];

/** Tiles fill their cell edge to edge, so they get no outline; floors and walls don't glow; dither repeated tile after tile reads as dotted rows. */
function lookFor(style: Style, kind: Kind): Look {
  if (kind === 'unit') return style.look;
  return { ...style.look, outline: 'none', dither: false, innerEdges: kind === 'tile' && style.look.innerEdges, glow: kind === 'ground' ? style.look.glow : 0 };
}

export function renderStyle(style: Style): Map<string, Sprite> {
  const kit: Kit = { pal: style.pal, form: style.form, px: 1 / style.size };
  const out = new Map<string, Sprite>();
  for (const entry of ENTRIES) {
    const sprite = render(entry.draw(kit), lookFor(style, entry.kind), style.size);
    out.set(entry.name, sprite);
    if (entry.night) out.set(`${entry.name}_dark`, recolour(sprite, nightOf));
  }
  return out;
}

// ------------------------------------------------------------ contact sheet

const SHEET_CELL = 128;

/** Scale `sprite` by a whole number with nearest-neighbour, and draw it over `into` at (x, y). */
function blit(into: Float32Array, width: number, sprite: Sprite, x: number, y: number, scale: number): void {
  for (let j = 0; j < sprite.size * scale; j++) {
    for (let i = 0; i < sprite.size * scale; i++) {
      const s = (Math.floor(j / scale) * sprite.size + Math.floor(i / scale)) * 4;
      const a = sprite.rgba[s + 3]!;
      if (a <= 0) continue;
      const d = ((y + j) * width + x + i) * 4;
      for (let c = 0; c < 3; c++) into[d + c] = sprite.rgba[s + c]! * a + into[d + c]! * (1 - a);
      into[d + 3] = 1;
    }
  }
}

function sheet(styles: readonly Style[]): Buffer {
  const names = ENTRIES.map((e) => e.name);
  const width = names.length * SHEET_CELL;
  const height = styles.length * SHEET_CELL;
  const rgba = new Float32Array(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([0.86, 0.83, 0.76, 1], i * 4);
  styles.forEach((style, row) => {
    const sprites = renderStyle(style);
    const scale = Math.max(1, Math.floor(SHEET_CELL / style.size));
    const pad = Math.floor((SHEET_CELL - style.size * scale) / 2);
    names.forEach((name, col) => {
      const entry = ENTRIES[col]!;
      if (entry.kind !== 'tile') blit(rgba, width, sprites.get('floor_1')!, col * SHEET_CELL + pad, row * SHEET_CELL + pad, scale);
      blit(rgba, width, sprites.get(name)!, col * SHEET_CELL + pad, row * SHEET_CELL + pad, scale);
    });
  });
  return encodePng(width, height, toBytes({ size: 0, rgba }));
}

// ------------------------------------------------------------ main

function main(args: readonly string[]): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../../public/art/styles');
  const only = args.includes('--style') ? args[args.indexOf('--style') + 1] : null;
  const styles = only ? STYLES.filter((s) => s.id === only) : STYLES;
  if (styles.length === 0) throw new Error(`No sprite style '${only}'`);
  for (const style of styles) {
    const dir = join(root, style.id);
    mkdirSync(dir, { recursive: true });
    const sprites = renderStyle(style);
    for (const [name, sprite] of sprites) writeFileSync(join(dir, `${name}.png`), encodePng(sprite.size, sprite.size, toBytes(sprite)));
    console.log(`${style.id}: ${sprites.size} sprites at ${style.size}px`);
  }
  writeFileSync(join(root, 'index.html'), reviewPage(STYLES, Date.now().toString(36)));
  if (args.includes('--sheet')) {
    const target = args[args.indexOf('--sheet') + 1];
    if (!target) throw new Error('--sheet needs a file name');
    writeFileSync(target, sheet(styles));
    console.log(`sheet: ${target}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
