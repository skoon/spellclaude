/** Colour arithmetic for the sprite renderer. Channels are 0..1 throughout; hue is in degrees. */

export type RGB = readonly [number, number, number];
export type HSL = readonly [number, number, number];

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

export function hexToRgb(hex: string): RGB {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Not a #rrggbb colour: '${hex}'`);
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHsl([r, g, b]: RGB): HSL {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb([h, s, l]: HSL): RGB {
  const hue = ((h % 360) + 360) % 360 / 360;
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number): number => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [channel(hue + 1 / 3), channel(hue), channel(hue - 1 / 3)];
}

/** Turn hue `from` toward `to` by at most `by` degrees, the short way round. */
export function hueToward(from: number, to: number, by: number): number {
  const delta = ((to - from + 540) % 360) - 180;
  return from + Math.sign(delta) * Math.min(Math.abs(delta), by);
}

export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
export const add = (a: RGB, b: RGB): RGB => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const clampRgb = (a: RGB): RGB => [clamp01(a[0]), clamp01(a[1]), clamp01(a[2])];

export const toLinear = (c: RGB): RGB => [c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2];
export const toSrgb = (c: RGB): RGB => [clamp01(c[0]) ** (1 / 2.2), clamp01(c[1]) ** (1 / 2.2), clamp01(c[2]) ** (1 / 2.2)];

export interface RampShift {
  /** Degrees a full shadow turns toward blue-violet. */
  readonly shadowHue: number;
  /** Degrees a full highlight turns toward warm yellow. */
  readonly lightHue: number;
  /** Multiplies saturation everywhere. */
  readonly saturation: number;
}

/**
 * One step of a pixel artist's colour ramp: `q` 0 is the deepest shadow, 1
 * the base lit colour, above 1 a highlight. Shadows deepen, saturate and cool;
 * highlights lift, desaturate and warm, so a ramp never reads as plain grey.
 */
export function ramp(base: RGB, q: number, shift: RampShift): RGB {
  const [h, s, l] = rgbToHsl(base);
  const light = q <= 1 ? clamp01(l * (0.32 + 0.68 * q) + (q - 0.7) * 0.06) : clamp01(l + (1 - l) * (q - 1) * 1.8);
  const sat = clamp01(s * shift.saturation * (q <= 1 ? 1 + 0.3 * (1 - q) : 1 - (q - 1) * 1.2));
  let hue = h;
  if (q < 0.65) hue = hueToward(h, 250, shift.shadowHue * (0.65 - q) / 0.65);
  else if (q > 0.85) hue = hueToward(h, 55, shift.lightHue * Math.min(1, (q - 0.85) / 0.3));
  return hslToRgb([hue, sat, light]);
}

/**
 * Night version of a tile colour: darkened and blended toward slate, like the
 * game's own dark-theme floors. Turning the hue instead sends cream through
 * green or red on its way to blue.
 */
const SLATE: RGB = [0.12, 0.15, 0.22];
export function nightOf(c: RGB): RGB {
  return mix(scale(c, 0.42), SLATE, 0.5);
}
