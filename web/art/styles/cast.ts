import { v, type Finish, type Material, type Part, type Shape } from './sculpt';

/**
 * The board's characters, fixtures and tiles as sculpted parts. Each recipe
 * is shared by every style; a style changes them through its palette (what
 * colour each material is) and its form (proportions, eyes, ornament).
 */

export interface Palette {
  readonly robe: string;
  readonly trim: string;
  /** The dark inside a hood. */
  readonly hollow: string;
  /** Eyes that shine. */
  readonly glow: string;
  readonly flame: string;
  readonly flameCore: string;
  readonly skin: string;
  readonly ink: string;
  readonly inkDark: string;
  readonly tide: string;
  readonly tideDark: string;
  readonly foam: string;
  readonly pearl: string;
  readonly mask: string;
  readonly iron: string;
  readonly ironDark: string;
  readonly crimson: string;
  readonly crimsonDark: string;
  readonly gold: string;
  readonly leather: string;
  readonly paper: string;
  readonly paperDark: string;
  readonly wood: string;
  readonly woodDark: string;
  readonly straw: string;
  readonly strawDark: string;
  readonly moss: string;
  readonly relic: string;
  readonly eyeWhite: string;
  readonly iris: string;
  readonly pupil: string;
  readonly blush: string;
  readonly floor: string;
  readonly grout: string;
  readonly wall: string;
  readonly mortar: string;
  readonly boards: string;
  readonly water: string;
  readonly waterLight: string;
  readonly ice: string;
  /** Lightning, and the violet sheen on oil. */
  readonly spark: string;
  readonly sparkCore: string;
  readonly oil: string;
  readonly sheen: string;
}

export interface Form {
  /** Head size against the standard figure. */
  readonly head: number;
  /** Body height against the standard figure. */
  readonly tall: number;
  /** Body width against the standard figure. */
  readonly slim: number;
  readonly eyes: 'big' | 'slit' | 'dot' | 'gleam';
  /** Thorns, crests and points. */
  readonly spikes: boolean;
  /** Ragged hems. */
  readonly tatters: boolean;
  readonly blush: boolean;
}

export interface Kit {
  readonly pal: Palette;
  readonly form: Form;
  /** One pixel, in sprite units: the smallest detail worth drawing. */
  readonly px: number;
}

// ------------------------------------------------------------ helpers

const ellipse = (cx: number, cy: number, rx: number, ry: number, rot?: number): Shape => ({ kind: 'ellipse', c: v(cx, cy), r: v(rx, ry), rot });
const box = (cx: number, cy: number, hx: number, hy: number, round = 0, rot?: number): Shape => ({ kind: 'box', c: v(cx, cy), h: v(hx, hy), round, rot });
const capsule = (ax: number, ay: number, bx: number, by: number, r: number, r2 = r): Shape => ({ kind: 'capsule', a: v(ax, ay), b: v(bx, by), r, r2 });
const poly = (pts: readonly (readonly [number, number])[], round = 0): Shape => ({ kind: 'poly', pts: pts.map(([x, y]) => v(x, y)), round });

const mat = (colour: string, finish: Finish, extra: Partial<Material> = {}): Material => ({ colour, finish, ...extra });
const part = (shape: Shape, material: Material, bevel: number, extra: Partial<Part> = {}): Part => ({ shape, mat: material, bevel, ...extra });
/** A detail painted onto another part: clipped to it, shaded with its slope, no inked rim of its own. */
const decal = (shape: Shape, material: Material, on: Part): Part => ({ shape, mat: material, bevel: 0.02, within: on, edge: false });

/** At least a pixel across, so a detail never vanishes between pixel centres. */
const atLeast = (k: Kit, r: number): number => Math.max(r, k.px * 0.75);

/** A ragged or straight hem along `y` from `x0` to `x1`, as polygon points from right to left. */
function hem(k: Kit, x0: number, x1: number, y: number): [number, number][] {
  if (!k.form.tatters) return [
    [x1, y],
    [x0, y],
  ];
  const teeth = 5;
  const pts: [number, number][] = [];
  for (let i = teeth * 2; i >= 0; i--) {
    const x = x0 + ((x1 - x0) * i) / (teeth * 2);
    pts.push([x, i % 2 === 0 ? y : y - 0.07]);
  }
  return pts;
}

/** Two eyes that shine out of a hood or a helm. */
function glowingEyes(k: Kit, cx: number, cy: number, spread: number, r: number, colour: string): Part[] {
  const lit = mat(colour, 'flat', { emissive: true });
  const at = (side: -1 | 1): Shape => {
    const x = cx + side * spread;
    switch (k.form.eyes) {
      case 'big':
        return ellipse(x, cy, atLeast(k, r * 1.5), atLeast(k, r * 1.9));
      case 'slit':
        return ellipse(x, cy, atLeast(k, r * 1.8), atLeast(k, r * 0.55), side * 0.4);
      case 'dot':
        return ellipse(x, cy, atLeast(k, r), atLeast(k, r));
      case 'gleam':
        return ellipse(x, cy, atLeast(k, r * 1.2), atLeast(k, r * 0.75));
    }
  };
  const eyes = [part(at(-1), lit, r, { edge: false }), part(at(1), lit, r, { edge: false })];
  if (k.form.eyes !== 'big') return eyes;
  const sparkle = mat('#ffffff', 'flat', { emissive: true });
  return eyes.concat([-1, 1].map((side) => part(ellipse(cx + side * spread - r * 0.5, cy - r * 0.8, atLeast(k, r * 0.5), atLeast(k, r * 0.5)), sparkle, r, { edge: false })));
}

/** A whole eye: white, iris, pupil and a wet glint. */
function eyeball(k: Kit, cx: number, cy: number, r: number, round = false): Part[] {
  const p = k.pal;
  const big = k.form.eyes === 'big';
  const white = part(ellipse(cx, cy, r * (big || round ? 1.05 : 1.35), r * (big ? 1.2 : 0.95)), mat(p.eyeWhite, 'gloss'), r * 0.8);
  const iris = part(ellipse(cx + r * 0.08, cy + r * 0.05, atLeast(k, r * (big ? 0.75 : 0.62)), atLeast(k, r * (big ? 0.85 : 0.62))), mat(p.iris, 'gloss'), r * 0.5, { edge: false });
  const pupil =
    k.form.eyes === 'slit'
      ? part(ellipse(cx + r * 0.08, cy + r * 0.05, atLeast(k, r * 0.14) * 0.7, r * 0.6), mat(p.pupil, 'flat'), r * 0.2, { edge: false })
      : part(ellipse(cx + r * 0.1, cy + r * 0.08, atLeast(k, r * 0.32), atLeast(k, r * 0.32)), mat(p.pupil, 'flat'), r * 0.2, { edge: false });
  const glint = part(ellipse(cx - r * 0.25, cy - r * 0.3, atLeast(k, r * (big ? 0.28 : 0.16)), atLeast(k, r * (big ? 0.28 : 0.16))), mat('#ffffff', 'flat', { emissive: true }), r * 0.1, { edge: false });
  return [white, iris, pupil, glint];
}

function blush(k: Kit, cx: number, cy: number, spread: number, r: number): Part[] {
  if (!k.form.blush) return [];
  const pink = mat(k.pal.blush, 'flat', { alpha: 0.75 });
  return [-1, 1].map((side) => part(ellipse(cx + side * spread, cy, atLeast(k, r * 1.3), atLeast(k, r * 0.7)), pink, r, { edge: false }));
}

/** Where a robed figure stands: hem on the ground, shoulders and head above by the style's proportions. */
function figure(k: Kit): { ground: number; shoulder: number; headY: number; headR: number; top: number; hemX: number } {
  const ground = 0.95;
  const shoulder = ground - 0.52 * k.form.tall;
  const headR = 0.165 * k.form.head;
  return { ground, shoulder, headY: shoulder - headR * 0.5, headR, top: 0.15 * k.form.slim, hemX: 0.27 * k.form.slim };
}

/** A robe with a stripe down the front and a band at the hem. */
function robe(k: Kit, cx: number, colour: string, band: string): Part[] {
  const f = figure(k);
  const body = part(
    poly([[cx - f.top, f.shoulder], [cx + f.top, f.shoulder], ...hem(k, cx - f.hemX, cx + f.hemX, f.ground)], 0.015),
    mat(colour, 'cloth'),
    0.13,
  );
  const stripe = decal(box(cx, (f.shoulder + f.ground) / 2, atLeast(k, 0.022), 0.5), mat(band, 'cloth'), body);
  const hemBand = decal(box(cx, f.ground - (k.form.tatters ? 0.1 : 0.03), 0.5, atLeast(k, 0.022)), mat(band, 'cloth'), body);
  return [body, stripe, hemBand];
}

/** A hood: the cowl, its point falling back, and the dark inside. */
function hood(k: Kit, cx: number, colour: string): { back: Part[]; front: Part[]; face: { x: number; y: number; r: number } } {
  const f = figure(k);
  const r = f.headR;
  const tipLength = k.form.spikes ? 1.75 : 1.2;
  const tip = part(capsule(cx - r * 0.1, f.headY - r * 0.5, cx - r * 0.75, f.headY - r * tipLength, r * 0.42, r * 0.08), mat(colour, 'cloth'), r * 0.3);
  const cowl = part(ellipse(cx, f.headY, r, r * 1.05), mat(colour, 'cloth'), r * 0.8);
  const face = { x: cx + r * 0.1, y: f.headY + r * 0.18, r };
  return { back: [tip], front: [cowl], face };
}

// ------------------------------------------------------------ the cast

/** The player: a hooded scribe in lapis, eyes lit under the cowl, a lamp-staff in hand. */
export function apostate(k: Kit): Part[] {
  const p = k.pal;
  const cx = 0.45;
  const f = figure(k);
  const sx = Math.min(0.88, cx + f.hemX + 0.09);
  const staff = part(capsule(sx, f.shoulder - 0.1, sx - 0.01, f.ground, atLeast(k, 0.022)), mat(p.wood, 'wood'), 0.02);
  const lampCap = part(box(sx, f.shoulder - 0.115, 0.04, atLeast(k, 0.02), 0.01), mat(p.gold, 'metal'), 0.02);
  const lamp = part(ellipse(sx, f.shoulder - 0.17, atLeast(k, 0.05), atLeast(k, 0.065)), mat(p.flame, 'flat', { emissive: true }), 0.05, { edge: false });
  const lampCore = part(ellipse(sx, f.shoulder - 0.16, atLeast(k, 0.022), atLeast(k, 0.03)), mat(p.flameCore, 'flat', { emissive: true }), 0.02, { edge: false });
  const h = hood(k, cx, p.robe);
  const hollow = part(ellipse(h.face.x, h.face.y, h.face.r * 0.62, h.face.r * 0.6), mat(p.hollow, 'flat'), 0.02, { edge: false });
  const eyes = glowingEyes(k, h.face.x, h.face.y + h.face.r * 0.05, h.face.r * 0.27, h.face.r * 0.11, p.glow);
  const shoulderX = cx + f.top * 0.8;
  const handY = f.shoulder + 0.19;
  const sleeve = part(capsule(shoulderX, f.shoulder + 0.05, sx - 0.03, handY, 0.055, 0.045), mat(p.robe, 'cloth'), 0.05);
  const hand = part(ellipse(sx - 0.005, handY, atLeast(k, 0.035), atLeast(k, 0.035)), mat(p.skin, 'skin'), 0.03);
  return [staff, ...h.back, ...robe(k, cx, p.robe, p.trim), ...h.front, hollow, ...eyes, sleeve, hand, lampCap, lamp, lampCore];
}

/** Sea-green robes, a pale mask, a hem of waves; a staff crowned with a pearl. */
export function tideAcolyte(k: Kit): Part[] {
  const p = k.pal;
  const cx = 0.55;
  const f = figure(k);
  const sx = Math.max(0.12, cx - f.hemX - 0.09);
  const staff = part(capsule(sx, f.shoulder - 0.12, sx + 0.01, f.ground, atLeast(k, 0.022)), mat(p.woodDark, 'wood'), 0.02);
  const setting = part(ellipse(sx, f.shoulder - 0.15, 0.05, 0.045), mat(p.gold, 'metal'), 0.03);
  const pearl = part(ellipse(sx, f.shoulder - 0.17, 0.042, 0.042), mat(p.pearl, 'gloss'), 0.04);
  const h = hood(k, cx, p.tide);
  const [body, stripe] = robe(k, cx, p.tide, p.tideDark);
  const waves: [number, number][] = [];
  for (let i = 0; i <= 16; i++) waves.push([cx - 0.4 + i * 0.05, f.ground - 0.08 - (i % 2 === 0 ? 0 : 0.035)]);
  const waveHem = decal(poly([[cx + 0.45, 1], [cx - 0.45, 1], ...waves], 0.01), mat(p.foam, 'cloth'), body!);
  const face = part(ellipse(h.face.x - 0.01, h.face.y, h.face.r * 0.58, h.face.r * 0.66), mat(p.mask, 'gloss'), h.face.r * 0.5);
  const mask = k.form.eyes === 'big' ? eyeSlits(k, h.face.x - 0.01, h.face.y - h.face.r * 0.05, h.face.r, p.pupil, false) : eyeSlits(k, h.face.x - 0.01, h.face.y - h.face.r * 0.05, h.face.r, k.form.eyes === 'slit' ? p.foam : p.pupil, k.form.eyes === 'slit');
  const sleeve = part(capsule(cx - f.top * 0.8, f.shoulder + 0.05, sx + 0.03, f.shoulder + 0.19, 0.055, 0.045), mat(p.tide, 'cloth'), 0.05);
  const hand = part(ellipse(sx + 0.005, f.shoulder + 0.19, atLeast(k, 0.035), atLeast(k, 0.035)), mat(p.mask, 'skin'), 0.03);
  return [staff, ...h.back, body!, stripe!, waveHem, ...h.front, face, ...mask, ...blush(k, h.face.x - 0.01, h.face.y + h.face.r * 0.3, h.face.r * 0.38, h.face.r * 0.1), sleeve, hand, setting, pearl];
}

/** The holes in a mask: round and dark, or narrow and lit. */
function eyeSlits(k: Kit, cx: number, cy: number, r: number, colour: string, lit: boolean): Part[] {
  const m = mat(colour, 'flat', { emissive: lit });
  const big = k.form.eyes === 'big';
  return [-1, 1].map((side) =>
    part(ellipse(cx + side * r * 0.26, cy, atLeast(k, r * (big ? 0.13 : 0.16)), atLeast(k, r * (big ? 0.17 : 0.06)), lit ? side * 0.35 : 0), m, 0.01, { edge: false }),
  );
}

/** A blot of living ink with drips. */
export function inkling(k: Kit): Part[] {
  const p = k.pal;
  const ink = mat(p.ink, 'gloss');
  const w = k.form.slim;
  const parts: Part[] = [];
  if (k.form.spikes)
    for (const [x, tip] of [
      [0.34, -0.5],
      [0.5, 0],
      [0.64, 0.45],
    ] as const)
      parts.push(part(capsule(x, 0.45, x + tip * 0.12, 0.17 + Math.abs(tip) * 0.08, 0.06, 0.008), ink, 0.04));
  parts.push(
    part(capsule(0.3, 0.76, 0.27, 0.92, 0.05, 0.028), ink, 0.04),
    part(capsule(0.68, 0.78, 0.71, 0.95, 0.045, 0.024), ink, 0.04),
    part(ellipse(0.5, 0.66, 0.34 * w, 0.26), ink, 0.2),
    part(ellipse(0.45, 0.48, 0.21 * w, 0.18), ink, 0.16),
    part(ellipse(0.7, 0.53, 0.1, 0.09), ink, 0.08),
    part(ellipse(0.2, 0.93, 0.03, 0.022), mat(p.inkDark, 'gloss'), 0.02),
  );
  switch (k.form.eyes) {
    case 'big':
      parts.push(...eyeball(k, 0.38, 0.56, 0.085), ...eyeball(k, 0.6, 0.56, 0.085));
      parts.push(part(capsule(0.45, 0.7, 0.53, 0.7, atLeast(k, 0.018)), mat(p.inkDark, 'flat'), 0.01, { edge: false }));
      parts.push(...blush(k, 0.49, 0.66, 0.2, 0.03));
      break;
    case 'slit':
      parts.push(...glowingEyes(k, 0.5, 0.56, 0.12, 0.035, p.glow), ...glowingEyes(k, 0.5, 0.45, 0.05, 0.022, p.glow));
      break;
    default:
      parts.push(...eyeball(k, 0.48, 0.57, 0.11));
  }
  return parts;
}

/** A great helm with a burning visor, over a tower shield. */
export function archivistSentinel(k: Kit): Part[] {
  const p = k.pal;
  const iron = mat(p.iron, 'metal');
  const hx = 0.58;
  // A helm is armour, not a face: it grows with the style's heads, but only half as much.
  const head = 1 + (k.form.head - 1) * 0.5;
  const helmY = 0.27 - (head - 1) * 0.05;
  const hr = 0.13 * head;
  const parts: Part[] = [];
  if (k.form.spikes) parts.push(part(poly([[hx - 0.03, helmY - hr], [hx + 0.03, helmY - hr], [hx, helmY - hr - 0.14]]), iron, 0.02));
  else parts.push(part(capsule(hx, helmY - hr, hx + 0.17, helmY - hr * 0.2, 0.05, 0.02), mat(p.crimson, 'cloth'), 0.04));
  parts.push(
    part(box(0.6, 0.6, 0.2, 0.25, 0.06), iron, 0.1),
    part(ellipse(0.74, 0.93, 0.07, 0.035), mat(p.ironDark, 'metal'), 0.03),
    part(ellipse(0.5, 0.93, 0.07, 0.035), mat(p.ironDark, 'metal'), 0.03),
  );
  const helm = part(box(hx, helmY, hr, hr * 1.1, hr * 0.45), iron, hr * 0.7);
  parts.push(helm, decal(box(hx + 0.02, helmY, hr * 0.85, atLeast(k, 0.022)), mat(p.flame, 'flat', { emissive: true }), helm));
  parts.push(decal(box(hx + 0.02, helmY + hr * 0.5, atLeast(k, 0.012), hr * 0.35), mat(p.ironDark, 'metal'), helm));
  for (const side of [-1, 1]) {
    parts.push(part(ellipse(0.6 + side * 0.2, 0.45, 0.1, 0.07), iron, 0.06));
    if (k.form.spikes) parts.push(part(poly([[0.6 + side * 0.15, 0.4], [0.6 + side * 0.24, 0.4], [0.6 + side * 0.25, 0.28]]), iron, 0.02));
  }
  const rim = part(box(0.4, 0.63, 0.21, 0.31, 0.06), mat(p.ironDark, 'metal'), 0.04);
  const face = part(box(0.4, 0.63, 0.175, 0.275, 0.045), mat(p.crimson, 'wood'), 0.05);
  parts.push(rim, face, decal(box(0.4, 0.63, atLeast(k, 0.03), 0.4), mat(p.gold, 'metal'), face), decal(box(0.4, 0.52, 0.3, atLeast(k, 0.03)), mat(p.gold, 'metal'), face));
  parts.push(part(ellipse(0.4, 0.52, 0.065, 0.065), mat(p.gold, 'metal'), 0.06));
  return parts;
}

/** A closed book bound with a strap, watching. */
export function boundTome(k: Kit): Part[] {
  const p = k.pal;
  const leather = mat(p.crimson, 'paper');
  const parts: Part[] = [];
  if (k.form.spikes) for (const y of [0.32, 0.55, 0.78]) parts.push(part(poly([[0.12, y - 0.04], [0.12, y + 0.04], [0.03, y]]), mat(p.iron, 'metal'), 0.02));
  parts.push(
    part(box(0.52, 0.58, 0.34, 0.28, 0.03), mat(p.paper, 'paper'), 0.02),
    part(capsule(0.15, 0.28, 0.15, 0.84, 0.05), mat(p.crimsonDark, 'paper'), 0.04),
  );
  const cover = part(box(0.47, 0.55, 0.33, 0.29, 0.035), leather, 0.06);
  parts.push(cover, decal(box(0.47, 0.55, 0.29, 0.25, 0.02), mat(p.crimsonDark, 'paper'), cover), decal(box(0.47, 0.55, 0.27, 0.23, 0.02), leather, cover));
  for (const [x, y] of [
    [0.19, 0.3],
    [0.75, 0.3],
    [0.19, 0.8],
    [0.75, 0.8],
  ] as const)
    parts.push(part(ellipse(x, y, atLeast(k, 0.04), atLeast(k, 0.04)), mat(p.gold, 'metal'), 0.03));
  parts.push(part(box(0.68, 0.62, 0.24, 0.05, 0.01), mat(p.leather, 'paper'), 0.03), part(box(0.83, 0.62, 0.05, 0.075, 0.015), mat(p.gold, 'metal'), 0.03));
  parts.push(...eyeball(k, 0.43, 0.45, 0.1));
  if (k.form.blush) parts.push(...blush(k, 0.43, 0.6, 0.17, 0.035));
  return parts;
}

/** The Warden: an open, waterlogged book with an eye in its spine. */
export function drownedLexicon(k: Kit): Part[] {
  const p = k.pal;
  const parts: Part[] = [];
  const coverMat = mat(p.tideDark, 'paper');
  for (const side of [-1, 1] as const) {
    const x = (d: number): number => 0.5 + side * d;
    parts.push(part(poly([[x(0), 0.36], [x(0.46), 0.27], [x(0.47), 0.76], [x(0), 0.86]], 0.015), coverMat, 0.04));
  }
  for (const side of [-1, 1] as const) {
    const x = (d: number): number => 0.5 + side * d;
    const page = part(poly([[x(0.02), 0.34], [x(0.42), 0.25], [x(0.43), 0.71], [x(0.02), 0.8]], 0.01), mat(p.paper, 'paper'), 0.05);
    parts.push(page);
    for (let i = 0; i < 5; i++) parts.push(decal(box(x(0.22), 0.38 + i * 0.075, 0.15, atLeast(k, 0.009), 0, -side * 0.22), mat(p.paperDark, 'flat'), page));
    parts.push(decal(ellipse(x(0.3), 0.62, 0.13, 0.08), mat(p.tide, 'flat', { alpha: 0.45 }), page));
    if (k.form.spikes) for (let i = 0; i < 4; i++) parts.push(part(poly([[x(0.04), 0.4 + i * 0.1], [x(0.04), 0.46 + i * 0.1], [x(0.11), 0.43 + i * 0.1]]), mat(p.eyeWhite, 'gloss'), 0.02));
  }
  parts.push(part(capsule(0.5, 0.34, 0.5, 0.86, 0.065), coverMat, 0.05));
  parts.push(...eyeball(k, 0.5, 0.56, 0.08, true));
  const weed = mat(p.moss, 'cloth');
  parts.push(part(capsule(0.17, 0.75, 0.14, 0.95, 0.03, 0.012), weed, 0.02), part(capsule(0.8, 0.77, 0.84, 0.93, 0.028, 0.01), weed, 0.02), part(capsule(0.62, 0.84, 0.6, 0.96, 0.022, 0.01), weed, 0.02));
  const drop = mat(p.waterLight, 'water', { alpha: 0.85 });
  parts.push(part(ellipse(0.36, 0.92, atLeast(k, 0.022), atLeast(k, 0.03)), drop, 0.02, { edge: false }), part(ellipse(0.93, 0.88, atLeast(k, 0.018), atLeast(k, 0.025)), drop, 0.02, { edge: false }));
  return parts;
}

/** The ward: a gilt casket on a lectern, its relic glowing. */
export function reliquary(k: Kit): Part[] {
  const p = k.pal;
  const gold = mat(p.gold, 'metal');
  const wood = mat(p.wood, 'wood');
  const casket = part(box(0.5, 0.47, 0.25, 0.12, 0.02), gold, 0.04);
  const parts: Part[] = [
    part(box(0.5, 0.93, 0.24, 0.03, 0.01), mat(p.woodDark, 'wood'), 0.02),
    part(box(0.5, 0.76, 0.06, 0.16, 0.01), wood, 0.04),
    part(poly([[0.2, 0.6], [0.8, 0.6], [0.74, 0.66], [0.26, 0.66]], 0.01), wood, 0.03),
    casket,
    decal(box(0.5, 0.48, 0.19, 0.07, 0.01), mat(p.robe, 'cloth'), casket),
  ];
  for (const x of [0.38, 0.5, 0.62]) parts.push(part(ellipse(x, 0.48, atLeast(k, 0.025), atLeast(k, 0.03)), mat(p.crimson, 'gloss'), 0.02, { edge: false }));
  parts.push(part(poly([[0.24, 0.36], [0.76, 0.36], [0.68, 0.27], [0.32, 0.27]], 0.01), gold, 0.03));
  for (const x of [0.25, 0.75]) parts.push(k.form.spikes ? part(poly([[x - 0.025, 0.36], [x + 0.025, 0.36], [x, 0.22]]), gold, 0.02) : part(ellipse(x, 0.33, atLeast(k, 0.03), atLeast(k, 0.03)), gold, 0.03));
  parts.push(part(ellipse(0.5, 0.17, 0.07, 0.09), mat(p.relic, 'flat', { emissive: true }), 0.07, { edge: false }));
  parts.push(part(box(0.5, 0.17, atLeast(k, 0.01), 0.13), mat(p.flameCore, 'flat', { emissive: true, alpha: 0.8 }), 0.01, { edge: false }));
  return parts;
}

/** The Testing Arena's straw target. */
export function dummy(k: Kit): Part[] {
  const p = k.pal;
  const straw = mat(p.straw, 'straw');
  const rope = mat(p.strawDark, 'straw');
  const head = 0.12 * k.form.head;
  const headY = 0.27 - (k.form.head - 1) * 0.06;
  const body = part(ellipse(0.5, 0.56, 0.19 * k.form.slim, 0.21), straw, 0.15);
  const skull = part(ellipse(0.5, headY, head, head), straw, head * 0.8);
  const parts: Part[] = [
    part(box(0.5, 0.95, 0.15, 0.025, 0.01), mat(p.woodDark, 'wood'), 0.02),
    part(box(0.5, 0.8, atLeast(k, 0.035), 0.16, 0.01), mat(p.wood, 'wood'), 0.03),
    part(capsule(0.13, 0.45, 0.87, 0.45, 0.05), straw, 0.04),
    part(capsule(0.1, 0.42, 0.06, 0.38, 0.03, 0.01), rope, 0.02),
    part(capsule(0.9, 0.42, 0.94, 0.38, 0.03, 0.01), rope, 0.02),
    body,
    decal(box(0.5, 0.4, 0.4, atLeast(k, 0.018)), rope, body),
    decal(box(0.5, 0.74, 0.4, atLeast(k, 0.018)), rope, body),
    part(ellipse(0.5, 0.57, 0.11, 0.11), mat(p.crimson, 'paper'), 0.03),
    part(ellipse(0.5, 0.57, 0.072, 0.072), mat(p.paper, 'paper'), 0.02, { edge: false }),
    part(ellipse(0.5, 0.57, atLeast(k, 0.035), atLeast(k, 0.035)), mat(p.crimson, 'paper'), 0.02, { edge: false }),
    part(capsule(0.5, headY - head * 0.8, 0.44, headY - head * 1.5, 0.025, 0.008), rope, 0.02),
    part(capsule(0.5, headY - head * 0.8, 0.57, headY - head * 1.45, 0.022, 0.008), rope, 0.02),
    skull,
    decal(box(0.5, headY + head * 0.75, 0.3, atLeast(k, 0.016)), rope, skull),
  ];
  const ink = mat(p.pupil, 'flat');
  const ey = headY - head * 0.05;
  switch (k.form.eyes) {
    case 'big':
      parts.push(...[-1, 1].map((s) => part(ellipse(0.5 + s * head * 0.42, ey, atLeast(k, head * 0.2), atLeast(k, head * 0.24)), ink, 0.01, { edge: false })));
      parts.push(...blush(k, 0.5, ey + head * 0.35, head * 0.6, head * 0.12));
      break;
    case 'slit':
      for (const s of [-1, 1])
        for (const t of [-1, 1]) parts.push(part(capsule(0.5 + s * head * 0.4 - head * 0.15, ey - t * head * 0.15, 0.5 + s * head * 0.4 + head * 0.15, ey + t * head * 0.15, atLeast(k, 0.01)), ink, 0.01, { edge: false }));
      parts.push(part(capsule(0.5 - head * 0.4, ey + head * 0.45, 0.5 + head * 0.4, ey + head * 0.45, atLeast(k, 0.01)), ink, 0.01, { edge: false }));
      break;
    case 'dot':
      parts.push(...[-1, 1].map((s) => part(ellipse(0.5 + s * head * 0.4, ey, atLeast(k, head * 0.12), atLeast(k, head * 0.12)), ink, 0.01, { edge: false })));
      break;
    case 'gleam':
      break;
  }
  return parts;
}

// ------------------------------------------------------------ fixtures

export function brazier(k: Kit, lit: boolean): Part[] {
  const p = k.pal;
  const iron = mat(p.ironDark, 'metal');
  const parts: Part[] = [
    part(capsule(0.3, 0.92, 0.42, 0.6, atLeast(k, 0.02)), iron, 0.02),
    part(capsule(0.7, 0.92, 0.58, 0.6, atLeast(k, 0.02)), iron, 0.02),
    part(capsule(0.5, 0.94, 0.5, 0.6, atLeast(k, 0.02)), iron, 0.02),
    part(poly([[0.22, 0.48], [0.78, 0.48], [0.66, 0.64], [0.34, 0.64]], 0.02), mat(p.iron, 'metal'), 0.04),
  ];
  if (!lit) return parts.concat(part(ellipse(0.5, 0.48, 0.24, 0.04), mat(p.woodDark, 'stone'), 0.02));
  parts.push(part(ellipse(0.5, 0.48, 0.24, 0.04), mat(p.flame, 'flat', { emissive: true }), 0.02, { edge: false }));
  parts.push(...flame(0.5, 0.5, 0.16, 0.36, p.flame, p.flameCore));
  return parts;
}

export function lever(k: Kit, pulled: boolean): Part[] {
  const p = k.pal;
  const tilt = pulled ? 0.22 : -0.22;
  return [
    part(box(0.5, 0.84, 0.2, 0.07, 0.02), mat(p.wall, 'stone'), 0.05),
    part(capsule(0.5, 0.8, 0.5 + tilt, 0.32, atLeast(k, 0.025)), mat(p.iron, 'metal'), 0.02),
    part(ellipse(0.5 + tilt * 1.05, 0.29, 0.06, 0.06), mat(p.crimson, 'gloss'), 0.05),
    part(ellipse(0.5, 0.8, 0.06, 0.04), mat(p.ironDark, 'metal'), 0.03),
  ];
}

function flame(cx: number, base: number, w: number, h: number, outer: string, core: string): Part[] {
  const tongue = (x: number, wide: number, tall: number): [number, number][] => {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 12; i++) {
      const t = Math.PI * (i / 12);
      pts.push([x + Math.cos(t) * wide, base - Math.sin(t) * wide * 0.8]);
    }
    pts.push([x - wide * 0.2, base - tall]);
    return pts.reverse();
  };
  return [
    part(poly(tongue(cx - w * 0.45, w * 0.55, h * 0.75)), mat(outer, 'flat', { emissive: true, alpha: 0.9 }), 0.03, { edge: false }),
    part(poly(tongue(cx + w * 0.4, w * 0.5, h * 0.65)), mat(outer, 'flat', { emissive: true, alpha: 0.9 }), 0.03, { edge: false }),
    part(poly(tongue(cx, w * 0.7, h)), mat(outer, 'flat', { emissive: true, alpha: 0.95 }), 0.03, { edge: false }),
    part(poly(tongue(cx + w * 0.05, w * 0.38, h * 0.55)), mat(core, 'flat', { emissive: true }), 0.03, { edge: false }),
  ];
}

// ------------------------------------------------------------ tiles

/** One bevelled flagstone per tile, so the grid reads; `variant` 2 is chipped, 3 is cracked. */
export function floor(k: Kit, variant: 1 | 2 | 3): Part[] {
  const p = k.pal;
  const slab = part(box(0.5, 0.5, 0.47, 0.47, 0.04), mat(p.floor, 'stone'), 0.07);
  const parts: Part[] = [part(box(0.5, 0.5, 0.6, 0.6), mat(p.grout, 'flat'), 0.01), slab];
  if (variant === 2) parts.push(part(poly([[0.97, 0.7], [0.97, 0.97], [0.7, 0.97], [0.78, 0.84]]), mat(p.grout, 'stone'), 0.03), part(ellipse(0.8, 0.8, 0.04, 0.03), mat(p.floor, 'stone'), 0.03));
  if (variant === 3) parts.push(decal(poly([[0.08, 0.36], [0.3, 0.55], [0.36, 0.52], [0.42, 0.62], [0.4, 0.64], [0.34, 0.56], [0.28, 0.58], [0.06, 0.4]]), mat(p.grout, 'flat'), slab));
  return parts;
}

/** The balcony's raised boards. */
export function floorHigh(k: Kit): Part[] {
  const p = k.pal;
  const parts: Part[] = [part(box(0.5, 0.5, 0.6, 0.6), mat(p.woodDark, 'flat'), 0.01)];
  for (const [x, y] of [
    [0.17, 0.3],
    [0.5, 0.7],
    [0.83, 0.45],
  ] as const) {
    parts.push(part(box(x, 0.5, 0.145, 0.6, 0.01), mat(p.boards, 'wood'), 0.04));
    parts.push(part(ellipse(x, y, atLeast(k, 0.02), atLeast(k, 0.02)), mat(p.ironDark, 'metal'), 0.01, { edge: false }));
  }
  return parts;
}

/** Dressed stone in offset courses; tiles seamlessly side by side. */
export function wall(k: Kit): Part[] {
  const p = k.pal;
  const parts: Part[] = [part(box(0.5, 0.5, 0.6, 0.6), mat(p.mortar, 'flat'), 0.01)];
  for (let row = 0; row < 4; row++) {
    const y = 0.125 + row * 0.25;
    for (let i = -1; i <= 2; i++) {
      const x = i * 0.5 + (row % 2 === 0 ? 0.25 : 0);
      parts.push(part(box(x, y, 0.235, 0.11, 0.02), mat(p.wall, 'stone'), 0.06));
    }
  }
  return parts;
}

/** A shipping crate: a frame, planks and a brace. */
export function crate(k: Kit): Part[] {
  const p = k.pal;
  const plank = mat(p.wood, 'wood');
  const frame = mat(p.boards, 'wood');
  const parts: Part[] = [part(box(0.5, 0.5, 0.46, 0.46, 0.03), mat(p.woodDark, 'wood'), 0.03)];
  for (const y of [0.29, 0.5, 0.71]) parts.push(part(box(0.5, y, 0.36, 0.095, 0.01), plank, 0.03));
  parts.push(part(capsule(0.2, 0.8, 0.8, 0.2, 0.06), frame, 0.04));
  parts.push(part(box(0.5, 0.1, 0.46, 0.07, 0.02), frame, 0.04), part(box(0.5, 0.9, 0.46, 0.07, 0.02), frame, 0.04));
  parts.push(part(box(0.1, 0.5, 0.07, 0.46, 0.02), frame, 0.04), part(box(0.9, 0.5, 0.07, 0.46, 0.02), frame, 0.04));
  for (const [x, y] of [
    [0.1, 0.1],
    [0.9, 0.1],
    [0.1, 0.9],
    [0.9, 0.9],
  ] as const)
    parts.push(part(ellipse(x, y, atLeast(k, 0.025), atLeast(k, 0.025)), mat(p.ironDark, 'metal'), 0.02, { edge: false }));
  return parts;
}

/** A bookcase: three shelves of spines. */
export function shelf(k: Kit): Part[] {
  const p = k.pal;
  const spines = [p.crimson, p.robe, p.moss, p.gold, p.tideDark, p.paperDark, p.crimsonDark, p.robe, p.leather];
  const parts: Part[] = [part(box(0.5, 0.5, 0.48, 0.48, 0.02), mat(p.wood, 'wood'), 0.05), part(box(0.5, 0.5, 0.39, 0.42, 0.01), mat(p.woodDark, 'flat'), 0.01)];
  let n = 0;
  for (const floorY of [0.34, 0.63, 0.92]) {
    let x = 0.12;
    while (x < 0.86) {
      const w = 0.06 + ((n * 37) % 5) * 0.012;
      const h = 0.18 + ((n * 53) % 4) * 0.018;
      const lean = n % 7 === 3 ? 0.18 : 0;
      const spine = part(box(x + w / 2, floorY - h / 2 - 0.01, w / 2, h / 2, 0.008, lean), mat(spines[n % spines.length]!, 'cloth'), 0.025);
      parts.push(spine);
      if (n % 3 === 0) parts.push(decal(box(x + w / 2, floorY - h * 0.7, w, atLeast(k, 0.012)), mat(p.gold, 'metal'), spine));
      x += w + 0.008;
      n++;
    }
    parts.push(part(box(0.5, floorY, 0.42, 0.03, 0.005), mat(p.wood, 'wood'), 0.02));
  }
  return parts;
}

/** Burning ground, drawn over the floor. */
export function flames(k: Kit): Part[] {
  const p = k.pal;
  return [...flame(0.3, 0.86, 0.14, 0.42, p.flame, p.flameCore), ...flame(0.66, 0.8, 0.17, 0.55, p.flame, p.flameCore), ...flame(0.48, 0.96, 0.12, 0.32, p.flame, p.flameCore)];
}

/** Standing water, drawn over the floor. */
export function puddle(k: Kit): Part[] {
  const p = k.pal;
  const water = mat(p.water, 'water', { alpha: 0.62 });
  const pool = part(ellipse(0.48, 0.56, 0.4, 0.3), water, 0.08);
  return [
    pool,
    part(ellipse(0.72, 0.36, 0.16, 0.12), water, 0.06),
    part(ellipse(0.36, 0.48, 0.13, atLeast(k, 0.025)), mat(p.waterLight, 'flat', { alpha: 0.8 }), 0.01, { edge: false }),
    part(ellipse(0.6, 0.68, 0.09, atLeast(k, 0.02)), mat(p.waterLight, 'flat', { alpha: 0.6 }), 0.01, { edge: false }),
  ];
}

/** Frozen ground: a sheet of ice scored with a crosshatch. */
export function ice(k: Kit): Part[] {
  const p = k.pal;
  const sheet = part(
    poly([[0.06, 0.1], [0.4, 0.05], [0.62, 0.1], [0.95, 0.06], [0.93, 0.5], [0.96, 0.92], [0.55, 0.95], [0.3, 0.9], [0.05, 0.94], [0.08, 0.55]], 0.03),
    mat(p.ice, 'gloss', { alpha: 0.88 }),
    0.05,
  );
  const scored = mat(p.water, 'flat');
  const lines: Part[] = [];
  // Scored lines in the ice's own blue, not ink: inked, a crosshatch this close reads as a black net.
  const score = (a: Shape): Part => ({ ...decal(a, scored, sheet), ink: false });
  for (let i = -3; i <= 3; i++) {
    const o = i * 0.32 + 0.16;
    lines.push(score(capsule(o, 0, o + 1, 1, atLeast(k, 0.012))), score(capsule(o + 1, 0, o, 1, atLeast(k, 0.012))));
  }
  const glint = mat('#ffffff', 'flat', { alpha: 0.9 });
  return [
    sheet,
    ...lines,
    part(ellipse(0.24, 0.22, 0.08, atLeast(k, 0.03)), glint, 0.01, { edge: false, ink: false }),
    part(ellipse(0.72, 0.66, 0.07, atLeast(k, 0.025)), glint, 0.01, { edge: false, ink: false }),
  ];
}

/** Charged ground: a violet haze and a zigzag bolt across it. */
export function charged(k: Kit): Part[] {
  const p = k.pal;
  // The haze runs past the square's edges so no edge of it is drawn.
  const parts: Part[] = [part(box(0.5, 0.5, 0.6, 0.6), mat(p.spark, 'flat', { alpha: 0.22 }), 0.01, { edge: false, ink: false })];
  const bolt = (pts: readonly (readonly [number, number])[], width: number, alpha: number): void => {
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!;
      const [bx, by] = pts[i]!;
      parts.push(part(capsule(ax, ay, bx, by, atLeast(k, width)), mat(p.spark, 'flat', { emissive: true, alpha }), 0.02, { edge: false }));
    }
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!;
      const [bx, by] = pts[i]!;
      parts.push(part(capsule(ax, ay, bx, by, atLeast(k, width * 0.4)), mat(p.sparkCore, 'flat', { emissive: true, alpha }), 0.01, { edge: false }));
    }
  };
  bolt([[0.02, 0.6], [0.24, 0.32], [0.46, 0.64], [0.68, 0.3], [0.98, 0.58]], 0.045, 1);
  bolt([[0.12, 0.88], [0.3, 0.76], [0.5, 0.9], [0.7, 0.78], [0.88, 0.9]], 0.025, 0.75);
  return parts;
}

/** Fallen stone in blocks. */
export function rubble(k: Kit): Part[] {
  const p = k.pal;
  const stone = mat(p.wall, 'stone');
  const block = (pts: readonly (readonly [number, number])[]): Part => part(poly(pts, 0.015), stone, 0.06);
  return [
    block([[0.08, 0.3], [0.42, 0.2], [0.47, 0.5], [0.13, 0.58]]),
    block([[0.55, 0.1], [0.8, 0.08], [0.82, 0.3], [0.57, 0.33]]),
    block([[0.56, 0.54], [0.91, 0.48], [0.93, 0.84], [0.6, 0.88]]),
    block([[0.18, 0.68], [0.41, 0.63], [0.43, 0.84], [0.21, 0.88]]),
    block([[0.44, 0.86], [0.56, 0.84], [0.57, 0.95], [0.45, 0.96]]),
    part(ellipse(0.5, 0.42, atLeast(k, 0.035), atLeast(k, 0.028)), mat(p.mortar, 'stone'), 0.02),
    part(ellipse(0.88, 0.2, atLeast(k, 0.03), atLeast(k, 0.024)), stone, 0.02),
  ];
}

/** Spilled oil: a dark pool with a sheen of light across it. */
export function oil(k: Kit): Part[] {
  const p = k.pal;
  const slick = mat(p.oil, 'gloss', { alpha: 0.9 });
  const pool = part(ellipse(0.48, 0.56, 0.42, 0.34), slick, 0.05);
  const parts: Part[] = [part(ellipse(0.72, 0.28, 0.18, 0.13), slick, 0.04), part(ellipse(0.22, 0.3, 0.13, 0.09), slick, 0.03), pool];
  const sheen = (y: number, colour: string, phase: number): void => {
    for (let i = 0; i < 8; i++) {
      const x0 = 0.08 + i * 0.105;
      const x1 = x0 + 0.105;
      const wave = (x: number): number => y + Math.sin(x * Math.PI * 2.4 + phase) * 0.035;
      parts.push({ ...decal(capsule(x0, wave(x0), x1, wave(x1), atLeast(k, 0.022)), mat(colour, 'flat', { alpha: 0.85 }), pool), ink: false });
    }
  };
  sheen(0.46, p.sheen, 0);
  sheen(0.66, p.spark, 1.6);
  return parts;
}

/** A pool of spilled ink, dotted. */
export function inkPool(k: Kit): Part[] {
  const p = k.pal;
  const ink = mat(p.ink, 'gloss', { alpha: 0.94 });
  const pool = part(ellipse(0.5, 0.55, 0.38, 0.3), ink, 0.06);
  const parts: Part[] = [part(ellipse(0.27, 0.3, 0.16, 0.13), ink, 0.05), part(ellipse(0.76, 0.8, 0.14, 0.1), ink, 0.04), pool];
  const dot = mat(p.spark, 'flat');
  for (const [row, y] of [0.38, 0.55, 0.72].entries())
    for (let x = row % 2 === 0 ? 0.2 : 0.3; x < 0.85; x += 0.2) parts.push({ ...decal(ellipse(x, y, atLeast(k, 0.032), atLeast(k, 0.032)), dot, pool), ink: false });
  parts.push(part(ellipse(0.9, 0.3, atLeast(k, 0.03), atLeast(k, 0.03)), ink, 0.02), part(ellipse(0.12, 0.84, atLeast(k, 0.025), atLeast(k, 0.025)), ink, 0.02));
  return parts;
}

/** An iron grate over a dark drain. */
export function grate(k: Kit): Part[] {
  const p = k.pal;
  const iron = mat(p.iron, 'metal');
  const parts: Part[] = [part(box(0.5, 0.5, 0.6, 0.6), mat(p.hollow, 'flat'), 0.01)];
  for (const at of [0.25, 0.75]) parts.push(part(box(at, 0.5, 0.07, 0.6), iron, 0.04));
  for (const at of [0.25, 0.75]) parts.push(part(box(0.5, at, 0.6, 0.07), iron, 0.04));
  for (const x of [0.25, 0.75]) for (const y of [0.25, 0.75]) parts.push(part(ellipse(x, y, atLeast(k, 0.03), atLeast(k, 0.03)), mat(p.ironDark, 'metal'), 0.02, { edge: false }));
  return parts;
}

/** A hanging curtain: a veil with heavy vertical folds. */
export function curtain(k: Kit): Part[] {
  const p = k.pal;
  const parts: Part[] = [part(box(0.5, 0.5, 0.6, 0.6), mat(p.crimson, 'flat', { alpha: 0.22 }), 0.01, { edge: false, ink: false })];
  for (const x of [0.17, 0.5, 0.83]) parts.push(part(box(x, 0.5, 0.07, 0.6), mat(p.crimson, 'cloth', { alpha: 0.82 }), 0.07));
  return parts;
}

/** A drop: the lip of the floor, a ledge far below, then dark. */
export function chasm(k: Kit): Part[] {
  const p = k.pal;
  return [
    part(box(0.5, 0.5, 0.6, 0.6), mat(p.hollow, 'flat'), 0.01),
    part(box(0.5, 0.34, 0.6, 0.035), mat(p.mortar, 'stone', { alpha: 0.55 }), 0.02),
    part(box(0.5, 0.04, 0.6, 0.1), mat(p.floor, 'stone'), 0.04),
  ];
}
