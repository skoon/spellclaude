import { add, clampRgb, hexToRgb, mix, ramp, scale, toLinear, toSrgb, type RGB, type RampShift } from './colour';

/**
 * A tiny sprite sculptor. A sprite is a list of parts, back to front; each
 * part is a shape (as a signed distance field, in units of the sprite box,
 * 0..1) and a material. Every part is lit as a raised surface whose edges
 * slope away, so one description renders as crisp banded pixel art, as soft
 * painted art, or as an inked woodcut, depending on the `Look`.
 */

export interface Vec {
  readonly x: number;
  readonly y: number;
}
export const v = (x: number, y: number): Vec => ({ x, y });

export type Shape =
  | { readonly kind: 'ellipse'; readonly c: Vec; readonly r: Vec; readonly rot?: number }
  | { readonly kind: 'box'; readonly c: Vec; readonly h: Vec; readonly round: number; readonly rot?: number }
  | { readonly kind: 'capsule'; readonly a: Vec; readonly b: Vec; readonly r: number; readonly r2: number }
  | { readonly kind: 'poly'; readonly pts: readonly Vec[]; readonly round: number };

export type Finish = 'cloth' | 'metal' | 'wood' | 'paper' | 'stone' | 'gloss' | 'skin' | 'straw' | 'water' | 'flat';

export interface Material {
  readonly colour: string;
  readonly finish: Finish;
  /** Lit from within: never shaded, and it glows onto its surroundings. */
  readonly emissive?: boolean;
  /** Below 1, what lies behind shows through. */
  readonly alpha?: number;
}

export interface Part {
  readonly shape: Shape;
  readonly mat: Material;
  /** How far in from its edge the surface rises, in sprite units. Large is round; small is a flat face with bevelled edges. */
  readonly bevel: number;
  /** Clip this part to another one's shape: a stripe on a robe, a panel on a lid. */
  readonly within?: Part;
  /** False to skip the inked edge where this part lies over another: eyes, highlights, glows. */
  readonly edge?: boolean;
  /** False to leave this part uninked in a woodcut: a wash or a sheen, not a drawn line. */
  readonly ink?: boolean;
}

// ------------------------------------------------------------ shapes

const rotate = (p: Vec, c: Vec, angle: number | undefined): Vec => {
  if (!angle) return { x: p.x - c.x, y: p.y - c.y };
  const s = Math.sin(-angle);
  const k = Math.cos(-angle);
  const x = p.x - c.x;
  const y = p.y - c.y;
  return { x: x * k - y * s, y: x * s + y * k };
};

function sdEllipse(p: Vec, r: Vec): number {
  const k0 = Math.hypot(p.x / r.x, p.y / r.y);
  if (k0 < 1e-9) return -Math.min(r.x, r.y);
  const k1 = Math.hypot(p.x / (r.x * r.x), p.y / (r.y * r.y));
  return (k0 * (k0 - 1)) / k1;
}

function sdBox(p: Vec, h: Vec, round: number): number {
  const qx = Math.abs(p.x) - h.x + round;
  const qy = Math.abs(p.y) - h.y + round;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - round;
}

function sdCapsule(p: Vec, a: Vec, b: Vec, r: number, r2: number): number {
  const pax = p.x - a.x;
  const pay = p.y - a.y;
  const bax = b.x - a.x;
  const bay = b.y - a.y;
  const t = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1e-9)));
  return Math.hypot(pax - bax * t, pay - bay * t) - (r + (r2 - r) * t);
}

function sdPoly(p: Vec, pts: readonly Vec[]): number {
  let d = (p.x - pts[0]!.x) ** 2 + (p.y - pts[0]!.y) ** 2;
  let sign = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const wx = p.x - a.x;
    const wy = p.y - a.y;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9)));
    d = Math.min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
    const c1 = p.y >= a.y;
    const c2 = p.y < b.y;
    const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sign = -sign;
  }
  return sign * Math.sqrt(d);
}

export function distance(shape: Shape, p: Vec): number {
  switch (shape.kind) {
    case 'ellipse':
      return sdEllipse(rotate(p, shape.c, shape.rot), shape.r);
    case 'box':
      return sdBox(rotate(p, shape.c, shape.rot), shape.h, shape.round);
    case 'capsule':
      return sdCapsule(p, shape.a, shape.b, shape.r, shape.r2);
    case 'poly':
      return sdPoly(p, shape.pts) - shape.round;
  }
}

export function partDistance(part: Part, p: Vec): number {
  const d = distance(part.shape, p);
  return part.within ? Math.max(d, partDistance(part.within, p)) : d;
}

// ------------------------------------------------------------ noise

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

const fbm = (x: number, y: number): number => noise(x, y) * 0.5 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.2;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number): number => BAYER[(y & 3) * 4 + (x & 3)]! / 16 - 0.5;

// ------------------------------------------------------------ the look

export type Outline = 'none' | 'colour' | 'black' | 'selout';

/** How a style turns lit surfaces into pixels. */
export interface Look extends RampShift {
  /** Subsamples per pixel, per axis: 1 is crisp pixel art, more is antialiased. */
  readonly samples: number;
  /** Shade bands for pixel art; null shades continuously. */
  readonly levels: number | null;
  readonly dither: boolean;
  readonly outline: Outline;
  readonly outlineColour: string;
  /** Darken a part's rim where it lies over another part. */
  readonly innerEdges: boolean;
  readonly ambient: number;
  /** How hard the light falls: 1 is plain, more is starker. */
  readonly contrast: number;
  /** Physically lit: linear colour, occlusion, specular, a cool rim light, surface texture. */
  readonly realism: boolean;
  /** A woodcut: flat watercolour tints, ink lines along every edge, hatching in shadow. */
  readonly woodcut: boolean;
  /** Glow radius around lit-from-within parts, in pixels. */
  readonly glow: number;
}

const LIGHT = (() => {
  const l = [-0.55, -0.75, 0.62];
  const n = Math.hypot(l[0]!, l[1]!, l[2]!);
  return { x: l[0]! / n, y: l[1]! / n, z: l[2]! / n };
})();
const HALF = (() => {
  const h = { x: LIGHT.x, y: LIGHT.y, z: LIGHT.z + 1 };
  const n = Math.hypot(h.x, h.y, h.z);
  return { x: h.x / n, y: h.y / n, z: h.z / n };
})();

const SPECULAR: Readonly<Record<Finish, { power: number; strength: number }>> = {
  cloth: { power: 6, strength: 0.03 },
  metal: { power: 28, strength: 0.85 },
  wood: { power: 12, strength: 0.08 },
  paper: { power: 8, strength: 0.04 },
  stone: { power: 10, strength: 0.06 },
  gloss: { power: 60, strength: 0.9 },
  skin: { power: 14, strength: 0.12 },
  straw: { power: 8, strength: 0.05 },
  water: { power: 90, strength: 1 },
  flat: { power: 1, strength: 0 },
};

// ------------------------------------------------------------ shading

interface Hit {
  readonly part: Part;
  readonly d: number;
}

/** The surface normal of a part at `p`: the slope of its raised profile. */
interface Normal {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** 0 at the part's edge, 1 once the surface has risen to its full height. */
  readonly rise: number;
}

function normalAt(part: Part, p: Vec, eps: number): Normal {
  const height = (q: Vec): number => {
    const t = Math.max(0, Math.min(1, -partDistance(part, q) / part.bevel));
    return part.bevel * Math.sqrt(1 - (1 - t) * (1 - t));
  };
  const dx = (height(v(p.x + eps, p.y)) - height(v(p.x - eps, p.y))) / (2 * eps);
  const dy = (height(v(p.x, p.y + eps)) - height(v(p.x, p.y - eps))) / (2 * eps);
  const n = Math.hypot(dx, dy, 1);
  const rise = Math.max(0, Math.min(1, -partDistance(part, p) / part.bevel));
  return { x: -dx / n, y: -dy / n, z: 1 / n, rise };
}

/** Grain the surface by its finish, as a multiplier near 1. */
function texture(finish: Finish, px: number, py: number, strength: number): number {
  switch (finish) {
    case 'stone':
      return 1 + (fbm(px * 0.35, py * 0.35) - 0.5) * 0.5 * strength;
    case 'wood':
      return 1 + (Math.sin(py * 0.9 + fbm(px * 0.2, py * 0.6) * 6) * 0.5) * 0.18 * strength;
    case 'straw':
      return 1 + (Math.sin(px * 1.6 + py * 0.3) * 0.5 + (noise(px * 0.8, py * 0.8) - 0.5)) * 0.25 * strength;
    case 'cloth':
      return 1 + (noise(px * 1.3, py * 1.3) - 0.5) * 0.1 * strength;
    case 'paper':
      return 1 + (noise(px * 2, py * 2) - 0.5) * 0.08 * strength;
    default:
      return 1;
  }
}

function shadeEmissive(look: Look, base: RGB, rise: number): RGB {
  const hot = look.levels ? Math.round(rise * 2) / 2 : rise;
  return mix(base, [1, 1, 0.92], 0.6 * hot);
}

/** Light on a facing relative to a face turned straight at the viewer: 1 is the base colour, above is lit, below is shade. */
function relativeLight(look: Look, n: Normal): number {
  const diffuse = Math.max(0, n.x * LIGHT.x + n.y * LIGHT.y + n.z * LIGHT.z);
  const s = (look.ambient + (1 - look.ambient) * diffuse) / (look.ambient + (1 - look.ambient) * LIGHT.z);
  return 1 + (s - 1) * look.contrast;
}

/** The colour bands of a pixel-art ramp, darkest first; the last is the highlight. */
export function bands(levels: number): number[] {
  const shades = levels - 1;
  return Array.from({ length: shades }, (_, i) => 0.4 + (0.6 * i) / Math.max(1, shades - 1)).concat(1.22);
}

function shadePixel(look: Look, base: RGB, finish: Finish, n: Normal, px: number, py: number): RGB {
  if (finish === 'flat') return ramp(base, 1, look);
  const steps = bands(look.levels!);
  // Dither already breaks up flat colour; texture on top of it is noise.
  const q = relativeLight(look, n) * texture(finish, px, py, look.dither ? 0.4 : 1);
  const spec = SPECULAR[finish];
  const shine = Math.pow(Math.max(0, n.x * HALF.x + n.y * HALF.y + n.z * HALF.z), spec.power) * spec.strength;
  if (shine > 0.4) return ramp(base, 1.45, look);
  const jitter = look.dither ? bayer(px, py) * 0.22 : 0;
  const target = q + jitter + (shine > 0.2 ? 0.2 : 0);
  let best = steps[0]!;
  for (const b of steps) if (Math.abs(b - target) < Math.abs(best - target)) best = b;
  return ramp(base, best, look);
}

const RIM = { x: 0.85, y: -0.1 };

function shadeRealistic(look: Look, base: RGB, finish: Finish, n: Normal, px: number, py: number): RGB {
  const albedo = scale(toLinear(base), texture(finish, px, py, 1.4));
  const wrap = finish === 'skin' || finish === 'cloth' ? 0.35 : 0.15;
  const diffuse = Math.max(0, (n.x * LIGHT.x + n.y * LIGHT.y + n.z * LIGHT.z + wrap) / (1 + wrap));
  const occlusion = 0.45 + 0.55 * Math.min(1, n.rise * 1.8);
  const spec = SPECULAR[finish];
  const shine = Math.pow(Math.max(0, n.x * HALF.x + n.y * HALF.y + n.z * HALF.z), spec.power * 1.5) * spec.strength;
  const rim = Math.max(0, n.x * RIM.x + n.y * RIM.y) * Math.pow(1 - n.z, 2) * 0.45;
  const sky: RGB = [0.55, 0.62, 0.85];
  let lit = scale(albedo, look.ambient * occlusion + diffuse * 1.05 * occlusion);
  if (finish === 'metal') lit = add(lit, scale(mix(sky, albedo, 0.5), (0.5 - n.y * 0.5) * 0.25 * occlusion));
  if (finish === 'skin') lit = add(lit, scale([0.6, 0.15, 0.08], (1 - diffuse) * 0.06));
  lit = add(lit, scale(finish === 'metal' ? mix(albedo, [1, 1, 1], 0.3) : [1, 0.97, 0.9], shine));
  lit = add(lit, scale(sky, rim * occlusion));
  return toSrgb(lit);
}

const INK: RGB = hexToRgb('#1d1724');

function shadeWoodcut(look: Look, base: RGB, finish: Finish, n: Normal, d: number, size: number, px: number, py: number, glowing: boolean, inked: boolean): RGB {
  // Every part carries an inked contour just inside its edge.
  if (inked && -d * size < 1.6) return INK;
  const q = relativeLight(look, n);
  const tint = ramp(base, finish === 'flat' ? 1 : Math.max(0.7, Math.min(1.1, 0.85 + 0.15 * q)), look);
  const paper = 0.95 + 0.05 * noise(px * 1.7, py * 1.7);
  let colour = scale(mix(tint, [0.96, 0.92, 0.82], finish === 'metal' ? 0 : 0.05), paper);
  // Pigment pools at the edge of each wash.
  if (-d * size < 3.2) colour = scale(colour, 0.88);
  if (finish === 'metal' && noise(px * 0.9, py * 0.9) > 0.72) colour = mix(colour, [1, 0.97, 0.8], 0.6);
  if (glowing || finish === 'flat') return colour;
  // Hatching where the light leaves; cross-hatching where it is gone.
  const period = 3;
  const dense = Math.max(0, Math.min(1, (1 - q) / 0.45));
  const along = ((((px - py) / period) % 1) + 1) % 1;
  const across = ((((px + py) / period) % 1) + 1) % 1;
  if (along < dense * 0.5) return INK;
  if (q < 0.62 && across < (0.62 - q) * 1.4) return INK;
  return colour;
}

// ------------------------------------------------------------ rendering

export interface Sprite {
  readonly size: number;
  /** Straight (not premultiplied) RGBA, 0..1, row by row from the top. */
  readonly rgba: Float32Array;
}

function hitsAt(parts: readonly Part[], p: Vec): Hit[] {
  const hits: Hit[] = [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]!;
    const d = partDistance(part, p);
    if (d < 0) {
      hits.push({ part, d });
      if ((part.mat.alpha ?? 1) >= 1) break;
    }
  }
  return hits;
}

function surface(look: Look, size: number, hit: Hit, p: Vec, px: number, py: number): RGB {
  const base = hexToRgb(hit.part.mat.colour);
  // A clipped part is painted onto the part it is clipped to, so it takes that part's slope.
  const n = normalAt(hit.part.within ?? hit.part, p, 0.6 / size);
  if (look.woodcut) {
    const glowing = Boolean(hit.part.mat.emissive);
    return shadeWoodcut(look, base, hit.part.mat.finish, n, hit.d, size, px, py, glowing, !glowing && hit.part.ink !== false);
  }
  if (hit.part.mat.emissive) return shadeEmissive(look, base, normalAt(hit.part, p, 0.6 / size).rise);
  if (look.realism) return shadeRealistic(look, base, hit.part.mat.finish, n, px, py);
  return shadePixel(look, base, hit.part.mat.finish, n, px, py);
}

/** Composite the hits at one sample, front to back, into a colour and coverage. */
function sample(look: Look, size: number, parts: readonly Part[], p: Vec, px: number, py: number): { colour: RGB; alpha: number } {
  const hits = hitsAt(parts, p);
  let colour: RGB = [0, 0, 0];
  let alpha = 0;
  for (const hit of hits) {
    const a = (hit.part.mat.alpha ?? 1) * (1 - alpha);
    colour = add(colour, scale(surface(look, size, hit, p, px, py), a));
    alpha += a;
  }
  return { colour: alpha > 0 ? scale(colour, 1 / alpha) : colour, alpha };
}

export function render(parts: readonly Part[], look: Look, size: number): Sprite {
  const rgba = new Float32Array(size * size * 4);
  const owner = new Int32Array(size * size).fill(-1);
  const n = look.samples;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum: RGB = [0, 0, 0];
      let cover = 0;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const px = x + (i + 0.5) / n;
          const py = y + (j + 0.5) / n;
          const s = sample(look, size, parts, v(px / size, py / size), n === 1 ? x : px, n === 1 ? y : py);
          sum = add(sum, scale(s.colour, s.alpha));
          cover += s.alpha;
        }
      }
      const k = (y * size + x) * 4;
      const alpha = cover / (n * n);
      const colour = cover > 0 ? scale(sum, 1 / cover) : sum;
      rgba[k] = colour[0];
      rgba[k + 1] = colour[1];
      rgba[k + 2] = colour[2];
      rgba[k + 3] = alpha;
      const top = hitsAt(parts, v((x + 0.5) / size, (y + 0.5) / size))[0];
      owner[y * size + x] = top ? parts.indexOf(top.part) : -1;
    }
  }
  if (look.innerEdges) innerEdges(rgba, owner, parts, size, look);
  if (look.outline !== 'none') outline(rgba, size, look);
  if (look.glow > 0) glow(rgba, owner, parts, size, look);
  return { size, rgba };
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Where a part lies over another, darken its rim: the inked line between arm and robe. */
function innerEdges(rgba: Float32Array, owner: Int32Array, parts: readonly Part[], size: number, look: Look): void {
  const darken: number[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const me = owner[y * size + x]!;
      if (me < 0 || parts[me]!.edge === false || parts[me]!.mat.emissive) continue;
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const other = owner[ny * size + nx]!;
        if (other >= 0 && other < me && parts[other]!.mat.colour !== parts[me]!.mat.colour) {
          darken.push(y * size + x);
          break;
        }
      }
    }
  }
  const k = look.outline === 'black' ? 0.35 : 0.6;
  for (const i of darken) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = rgba[i * 4 + c]! * k;
}

/** A one-pixel outline around the silhouette: black, a dark shade of what it borders, or a selective one. */
function outline(rgba: Float32Array, size: number, look: Look): void {
  const filled = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < size && y < size && rgba[(y * size + x) * 4 + 3]! > 0.5;
  const fixed = hexToRgb(look.outlineColour);
  const writes: { i: number; c: RGB }[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (filled(x, y)) continue;
      const touching = NEIGHBOURS.map(([dx, dy]) => [x + dx, y + dy] as const).filter(([nx, ny]) => filled(nx, ny));
      if (touching.length === 0) continue;
      const [nx, ny] = touching[0]!;
      const j = (ny * size + nx) * 4;
      const beside: RGB = [rgba[j]!, rgba[j + 1]!, rgba[j + 2]!];
      // A selective outline is lighter where the light falls (top and left).
      const lit = touching.some(([tx, ty]) => tx > x || ty > y);
      const c = look.outline === 'black' ? fixed : look.outline === 'colour' ? ramp(beside, 0.15, look) : scale(beside, lit ? 0.55 : 0.4);
      writes.push({ i: y * size + x, c });
    }
  }
  for (const { i, c } of writes) {
    rgba[i * 4] = c[0];
    rgba[i * 4 + 1] = c[1];
    rgba[i * 4 + 2] = c[2];
    rgba[i * 4 + 3] = 1;
  }
}

/** Light spills from glowing parts onto everything near them, and into the air around. */
function glow(rgba: Float32Array, owner: Int32Array, parts: readonly Part[], size: number, look: Look): void {
  const r = look.glow;
  const add2 = new Float32Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const me = owner[y * size + x]!;
      if (me < 0 || !parts[me]!.mat.emissive) continue;
      const c = hexToRgb(parts[me]!.mat.colour);
      for (let gy = Math.max(0, Math.floor(y - r)); gy <= Math.min(size - 1, Math.ceil(y + r)); gy++) {
        for (let gx = Math.max(0, Math.floor(x - r)); gx <= Math.min(size - 1, Math.ceil(x + r)); gx++) {
          const d = Math.hypot(gx - x, gy - y);
          if (d > r || d === 0) continue;
          const w = (1 - d / r) ** 2 * 0.16;
          const k = (gy * size + gx) * 4;
          add2[k] = add2[k]! + c[0] * w;
          add2[k + 1] = add2[k + 1]! + c[1] * w;
          add2[k + 2] = add2[k + 2]! + c[2] * w;
          add2[k + 3] = add2[k + 3]! + w;
        }
      }
    }
  }
  for (let i = 0; i < size * size; i++) {
    const w = Math.min(1, add2[i * 4 + 3]!);
    if (w <= 0) continue;
    const a = rgba[i * 4 + 3]!;
    const tint: RGB = [add2[i * 4]! / add2[i * 4 + 3]!, add2[i * 4 + 1]! / add2[i * 4 + 3]!, add2[i * 4 + 2]! / add2[i * 4 + 3]!];
    if (a > 0) {
      const lit = clampRgb(add([rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!], scale(tint, w * 0.9)));
      rgba[i * 4] = lit[0];
      rgba[i * 4 + 1] = lit[1];
      rgba[i * 4 + 2] = lit[2];
    } else {
      const halo = look.levels ? (w > 0.25 ? 0.55 : w > 0.1 ? 0.3 : 0) : Math.min(0.7, w * 1.4);
      if (halo <= 0) continue;
      rgba[i * 4] = tint[0];
      rgba[i * 4 + 1] = tint[1];
      rgba[i * 4 + 2] = tint[2];
      rgba[i * 4 + 3] = halo;
    }
  }
}

/** To bytes, for the PNG writer. */
export function toBytes(sprite: Sprite): Uint8Array {
  return Uint8Array.from(sprite.rgba, (c) => Math.round(Math.max(0, Math.min(1, c)) * 255));
}

/** Apply a colour transform to every pixel, keeping alpha: the night version of a tile. */
export function recolour(sprite: Sprite, f: (c: RGB) => RGB): Sprite {
  const rgba = Float32Array.from(sprite.rgba);
  for (let i = 0; i < rgba.length; i += 4) {
    const c = f([rgba[i]!, rgba[i + 1]!, rgba[i + 2]!]);
    rgba[i] = c[0];
    rgba[i + 1] = c[1];
    rgba[i + 2] = c[2];
  }
  return { size: sprite.size, rgba };
}
