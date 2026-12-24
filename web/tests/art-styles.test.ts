import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { ENTRIES, renderStyle } from '@/art/styles/build';
import { hexToRgb, hslToRgb, hueToward, nightOf, ramp, rgbToHsl, type RGB } from '@/art/styles/colour';
import { reviewPage } from '@/art/styles/page';
import { crc32, encodePng } from '@/art/styles/png';
import { bands, distance, partDistance, recolour, render, toBytes, v, type Look, type Part } from '@/art/styles/sculpt';
import { STYLES, styleById } from '@/art/styles/styles';
import { DEFAULT_SET, SPRITE_NAMES, SPRITE_SETS, chosenSet, spritePath } from '@/features/board/sprites';

const LOOK: Look = {
  samples: 1,
  levels: 4,
  dither: false,
  outline: 'none',
  outlineColour: '#000000',
  innerEdges: false,
  ambient: 0.4,
  contrast: 1,
  realism: false,
  woodcut: false,
  glow: 0,
  shadowHue: 30,
  lightHue: 10,
  saturation: 1,
};

const disc = (colour = '#2c4e9e', extra: Partial<Part> = {}): Part => ({ shape: { kind: 'ellipse', c: v(0.5, 0.5), r: v(0.3, 0.3) }, mat: { colour, finish: 'cloth' }, bevel: 0.2, ...extra });
const pixel = (rgba: Float32Array, size: number, x: number, y: number): number[] => Array.from(rgba.slice((y * size + x) * 4, (y * size + x) * 4 + 4));
const lightness = (c: RGB): number => rgbToHsl(c)[2];

describe('PNG writer', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes a signature, an RGBA header and rows that inflate back to the pixels', () => {
    const rgba = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 10, 20, 30, 40]);
    const png = encodePng(2, 2, rgba);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.toString('ascii', 12, 16)).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(2);
    expect(png.readUInt32BE(20)).toBe(2);
    expect([png[24], png[25]]).toEqual([8, 6]);
    const idatLength = png.readUInt32BE(33);
    expect(png.toString('ascii', 37, 41)).toBe('IDAT');
    const rows = inflateSync(png.subarray(41, 41 + idatLength));
    expect([...rows]).toEqual([0, ...rgba.subarray(0, 8), 0, ...rgba.subarray(8)]);
    expect(png.toString('ascii', png.length - 8, png.length - 4)).toBe('IEND');
  });

  it('refuses pixels that do not match the size', () => {
    expect(() => encodePng(2, 2, new Uint8Array(12))).toThrow(/Expected 16 bytes/);
  });
});

describe('colour', () => {
  it('reads hex colours and refuses anything else', () => {
    expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
    expect(() => hexToRgb('red')).toThrow(/#rrggbb/);
  });

  it('round-trips through HSL', () => {
    for (const hex of ['#2c4e9e', '#d9ab3a', '#3f7d47', '#777777']) {
      const rgb = hexToRgb(hex);
      hslToRgb(rgbToHsl(rgb)).forEach((c, i) => expect(c).toBeCloseTo(rgb[i]!, 6));
    }
  });

  it('turns hue the short way round, by at most the given step', () => {
    expect(hueToward(350, 20, 10)).toBe(360);
    expect(hueToward(20, 350, 10)).toBe(10);
    expect(hueToward(100, 110, 30)).toBe(110);
  });

  it('ramps darker and cooler in shadow, lighter in highlight, and keeps the base at 1', () => {
    const base = hexToRgb('#b8392f');
    const shift = { shadowHue: 30, lightHue: 10, saturation: 1 };
    expect(lightness(ramp(base, 1, shift))).toBeCloseTo(lightness(base), 1);
    expect(lightness(ramp(base, 0.4, shift))).toBeLessThan(lightness(base));
    expect(lightness(ramp(base, 1.22, shift))).toBeGreaterThan(lightness(base));
    // Red turns toward violet in shadow: its hue goes down past 0 to the 300s.
    const shadowHue = rgbToHsl(ramp(base, 0.2, shift))[0];
    expect(shadowHue > 300 || shadowHue < rgbToHsl(base)[0]).toBe(true);
  });

  it('makes a dark-theme tile colour darker and closer to slate, without turning cream green', () => {
    const cream = hexToRgb('#f6ecda');
    const night = nightOf(cream);
    expect(lightness(night)).toBeLessThan(lightness(cream) * 0.5);
    expect(night[2]).toBeGreaterThanOrEqual(night[1]);
    expect(night[1]).toBeLessThanOrEqual(night[0] + 0.03);
  });

  it('gives each pixel ramp its shade bands darkest first, ending in one highlight', () => {
    [0.4, 0.7, 1, 1.22].forEach((b, i) => expect(bands(4)[i]).toBeCloseTo(b, 9));
    expect(bands(5)).toHaveLength(5);
    expect(bands(5).at(-2)).toBe(1);
  });
});

describe('sculptor', () => {
  it('measures each shape negative inside and positive outside', () => {
    const shapes = [
      { kind: 'ellipse', c: v(0.5, 0.5), r: v(0.3, 0.2) },
      { kind: 'box', c: v(0.5, 0.5), h: v(0.2, 0.3), round: 0.05, rot: 0.3 },
      { kind: 'capsule', a: v(0.3, 0.5), b: v(0.7, 0.5), r: 0.1, r2: 0.05 },
      { kind: 'poly', pts: [v(0.2, 0.2), v(0.8, 0.2), v(0.5, 0.8)], round: 0 },
    ] as const;
    for (const shape of shapes) {
      expect(distance(shape, v(0.5, 0.45))).toBeLessThan(0);
      expect(distance(shape, v(0.02, 0.98))).toBeGreaterThan(0);
    }
  });

  it('clips a part to the part it is painted on', () => {
    const robe = disc();
    const stripe: Part = { shape: { kind: 'box', c: v(0.5, 0.5), h: v(0.05, 1), round: 0 }, mat: { colour: '#d9ab3a', finish: 'cloth' }, bevel: 0.02, within: robe };
    expect(partDistance(stripe, v(0.5, 0.5))).toBeLessThan(0);
    expect(partDistance(stripe, v(0.5, 0.95))).toBeGreaterThan(0);
  });

  it('renders crisp pixel art: solid inside, clear outside, lit top-left and shaded bottom-right', () => {
    const sprite = render([disc()], LOOK, 16);
    expect(pixel(sprite.rgba, 16, 8, 8)[3]).toBe(1);
    expect(pixel(sprite.rgba, 16, 0, 0)[3]).toBe(0);
    expect(new Set(Array.from(sprite.rgba.filter((_, i) => i % 4 === 3)))).toEqual(new Set([0, 1]));
    const lit = pixel(sprite.rgba, 16, 5, 5);
    const shaded = pixel(sprite.rgba, 16, 11, 11);
    expect(lightness([lit[0]!, lit[1]!, lit[2]!])).toBeGreaterThan(lightness([shaded[0]!, shaded[1]!, shaded[2]!]));
  });

  it('antialiases the edge when it supersamples', () => {
    const sprite = render([disc()], { ...LOOK, samples: 3, levels: null }, 16);
    const alphas = Array.from(sprite.rgba.filter((_, i) => i % 4 === 3));
    expect(alphas.some((a) => a > 0 && a < 1)).toBe(true);
  });

  it('draws a one-pixel outline in the style colour around the silhouette', () => {
    const plain = render([disc()], LOOK, 16);
    const outlined = render([disc()], { ...LOOK, outline: 'black', outlineColour: '#ff0000' }, 16);
    const count = (rgba: Float32Array) => Array.from(rgba.filter((_, i) => i % 4 === 3)).filter((a) => a > 0).length;
    expect(count(outlined.rgba)).toBeGreaterThan(count(plain.rgba));
    const edge = Array.from({ length: 16 }, (_, x) => pixel(outlined.rgba, 16, x, 8)).find((p) => p[3] === 1)!;
    expect(edge.slice(0, 3)).toEqual([1, 0, 0]);
  });

  it('spills a glow from lit-from-within parts into the air around them', () => {
    const lamp = disc('#ffd866', { mat: { colour: '#ffd866', finish: 'flat', emissive: true }, shape: { kind: 'ellipse', c: v(0.5, 0.5), r: v(0.15, 0.15) } });
    const dark = render([lamp], LOOK, 16);
    const glowing = render([lamp], { ...LOOK, glow: 3 }, 16);
    const halo = (rgba: Float32Array) => Array.from(rgba.filter((_, i) => i % 4 === 3)).filter((a) => a > 0 && a < 1).length;
    expect(halo(dark.rgba)).toBe(0);
    expect(halo(glowing.rgba)).toBeGreaterThan(0);
  });

  it('inks a woodcut part along its edge', () => {
    const sprite = render([disc('#e2dac6')], { ...LOOK, samples: 1, levels: null, woodcut: true }, 32);
    const rim = Array.from({ length: 32 }, (_, x) => pixel(sprite.rgba, 32, x, 16)).find((p) => p[3] === 1)!;
    expect(lightness([rim[0]!, rim[1]!, rim[2]!])).toBeLessThan(0.2);
  });

  it('leaves a woodcut wash uninked when asked', () => {
    const look = { ...LOOK, samples: 1, levels: null, woodcut: true };
    const rim = (part: Part) => {
      const sprite = render([part], look, 32);
      const p = Array.from({ length: 32 }, (_, x) => pixel(sprite.rgba, 32, x, 16)).find((q) => q[3] === 1)!;
      return lightness([p[0]!, p[1]!, p[2]!]);
    };
    expect(rim(disc('#e2dac6', { ink: false }))).toBeGreaterThan(0.5);
    expect(rim(disc('#e2dac6'))).toBeLessThan(0.2);
  });

  it('recolours every pixel but keeps coverage', () => {
    const sprite = render([disc()], LOOK, 8);
    const black = recolour(sprite, () => [0, 0, 0]);
    expect(Array.from(black.rgba.filter((_, i) => i % 4 === 3))).toEqual(Array.from(sprite.rgba.filter((_, i) => i % 4 === 3)));
    expect(Math.max(...Array.from(black.rgba.filter((_, i) => i % 4 !== 3)))).toBe(0);
    expect(toBytes(black)).toHaveLength(8 * 8 * 4);
  });
});

describe('styles', () => {
  it('offers the five takes asked for, each with its own name', () => {
    expect(STYLES.map((s) => s.id)).toEqual(['cute', 'gothic', 'snes', 'realistic', 'woodcut']);
    expect(styleById('gothic').name).toBe('Gothic');
    expect(() => styleById('baroque')).toThrow(/No sprite style 'baroque'/);
  });

  it('matches the game: every style is a sprite set, served from its folder and smoothed the same way', () => {
    expect(new Set(Object.keys(SPRITE_SETS))).toEqual(new Set(['original', ...STYLES.map((s) => s.id)]));
    for (const style of STYLES) expect(SPRITE_SETS[style.id]).toEqual({ base: `art/styles/${style.id}/`, smooth: style.smooth });
    expect(SPRITE_SETS.original).toEqual({ base: 'art/sprites/', smooth: false });
  });

  it('makes the woodcut the game\'s own set', () => {
    expect(DEFAULT_SET).toBe('woodcut');
    expect(styleById(DEFAULT_SET).smooth).toBe(true);
  });

  it('draws exactly the sprites the board loads', () => {
    const drawn = ENTRIES.flatMap((e) => (e.night ? [e.name, `${e.name}_dark`] : [e.name]));
    expect(drawn.sort()).toEqual([...SPRITE_NAMES].sort());
  });

  it('renders every sprite of a style at its size, with something on every one', () => {
    const style = styleById('cute');
    const sprites = renderStyle(style);
    expect(new Set(sprites.keys())).toEqual(new Set(SPRITE_NAMES));
    for (const [name, sprite] of sprites) {
      expect(sprite.size, name).toBe(style.size);
      expect(sprite.rgba.some((c, i) => i % 4 === 3 && c > 0), name).toBe(true);
    }
    const unit = sprites.get('apostate')!;
    expect(pixel(unit.rgba, unit.size, 0, unit.size - 1)[3], 'a unit leaves its corners clear').toBe(0);
    const floor = sprites.get('floor_1')!;
    expect(pixel(floor.rgba, floor.size, 0, 0)[3], 'a floor fills its square').toBe(1);
  });
});

describe('review page', () => {
  it('lists the original pixel art first, then every style, with a way to try each on the board', () => {
    const html = reviewPage(STYLES, 'v1');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Sprite Takes</title>');
    const sets = JSON.parse(/const SETS = (.*);/.exec(html)![1]!) as { id: string; base: string }[];
    expect(sets.map((s) => s.id)).toEqual(['original', ...STYLES.map((s) => s.id)]);
    expect(sets[0]!.base).toBe('../sprites/');
    expect(sets[1]!.base).toBe('cute/');
    expect(html).toContain("'../../?sprites=' + set.id");
    expect(html).toContain('const VERSION = "v1";');
    expect(html).toContain('const DEFAULT_SET = "woodcut";');
  });

  it('finds its sprites beside it, wherever the game is served from', () => {
    const page = 'https://example.test/game/art/styles/index.html';
    const sets = JSON.parse(/const SETS = (.*);/.exec(reviewPage(STYLES, 'v1'))![1]!) as { id: string; base: string }[];
    const served = Object.fromEntries(sets.map((s) => [s.id, new URL(s.base, page).pathname]));
    expect(served).toEqual(Object.fromEntries(Object.entries(SPRITE_SETS).map(([id, set]) => [id, new URL(set.base, 'https://example.test/game/').pathname])));
  });
});

describe('sprite set switch', () => {
  it('reads the set from the page address, and draws the woodcut without one', () => {
    expect(chosenSet('?sprites=gothic')).toBe('gothic');
    expect(chosenSet('?seed=4&sprites=original')).toBe('original');
    expect(chosenSet('')).toBe('woodcut');
    expect(chosenSet('?sprites=')).toBe('woodcut');
  });

  it('reports an unknown set and keeps the game sprites', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(chosenSet('?sprites=baroque')).toBe('woodcut');
    expect(error).toHaveBeenCalledWith(expect.stringContaining("No sprite set 'baroque'"));
    error.mockRestore();
  });

  it('takes every sprite from the chosen set', () => {
    expect(spritePath('apostate', 'woodcut')).toBe('art/styles/woodcut/apostate.png');
    expect(spritePath('ink', 'gothic')).toBe('art/styles/gothic/ink.png');
    expect(spritePath('ink', 'original')).toBe('art/sprites/ink.png');
    expect(() => spritePath('ink', 'baroque')).toThrow(/No sprite set 'baroque'/);
  });

  it.each(Object.keys(SPRITE_SETS))('finds the %s sprites when the game is served from a subfolder, as on GitHub Pages', (set) => {
    const { pathname } = new URL(spritePath('apostate', set), 'https://example.test/game/');
    expect(pathname).toMatch(/^\/game\/art\/.+\/apostate\.png$/);
  });
});
