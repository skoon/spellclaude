import type { Coord } from '@engine/api';
import { STATUS_NAMES } from '@engine/api';
import { groundColour, type Paint } from './paint';
import { airPattern, groundPattern, sourcePattern } from './motifs';
import { dangerByTile, type Scene, type SceneTile, type SceneUnit } from './scene';
import { unitSprite, type Sprites } from './sprites';
import type { TextureId, Textures } from './textures';
import type { Frame, Mark } from './timeline';

/**
 * The board, painted (GAME_DESIGN.md §5.2): vellum under everything, terrain
 * in its Source's colour and pattern, woodcut silhouettes for units, red
 * intent edges weighted by damage. A pure function of its inputs onto a 2D
 * context: the Board component owns the canvas, this owns the picture.
 */

export type Ctx2D = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'translate'
  | 'clearRect'
  | 'fillRect'
  | 'strokeRect'
  | 'beginPath'
  | 'closePath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'ellipse'
  | 'quadraticCurveTo'
  | 'rect'
  | 'fill'
  | 'stroke'
  | 'fillText'
  | 'strokeText'
  | 'setLineDash'
  | 'drawImage'
  | 'createRadialGradient'
> & {
  fillStyle: CanvasRenderingContext2D['fillStyle'];
  strokeStyle: CanvasRenderingContext2D['strokeStyle'];
  lineWidth: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  globalAlpha: number;
  lineCap: CanvasLineCap;
  imageSmoothingEnabled: boolean;
  filter: string;
};

/** What the renderer reports as it draws: which layer, which unit, which pattern on which tile. */
export type TraceEvent = { readonly layer: Layer } | { readonly unit: number; readonly ghost: boolean } | { readonly pattern: TextureId; readonly at: Coord };

export interface RenderInput {
  readonly scene: Scene;
  /** Tile size in CSS pixels. */
  readonly cell: number;
  readonly paint: Paint;
  readonly textures: Textures;
  /** Pixel-art sprites for the painted view; anything missing is drawn in vectors. */
  readonly sprites?: Sprites;
  /** Draw sprites smoothed: for painted sprite sets. Pixel art stays crisp. */
  readonly smooth?: boolean;
  readonly frame?: Frame | null;
  /** Seconds on the ambient clock that makes units breathe and fire flicker; null keeps the board still. */
  readonly ambient?: number | null;
  readonly trace?: (event: TraceEvent) => void;
}

export const LAYERS = ['ground', 'terrain', 'structures', 'lighting', 'persistents', 'highlights', 'path', 'units', 'intents', 'effects', 'cursor'] as const;
export type Layer = (typeof LAYERS)[number];

export function renderScene(ctx: Ctx2D, input: RenderInput): void {
  const { scene, cell } = input;
  ctx.clearRect(0, 0, scene.width * cell, scene.height * cell);
  ctx.imageSmoothingEnabled = input.smooth ?? false;
  const shake = input.frame?.shake ?? 0;
  for (const layer of LAYERS) {
    input.trace?.({ layer });
    ctx.save();
    // A big hit jolts everything but the cursor, which stays where the keyboard put it.
    if (shake > 0 && layer !== 'cursor') ctx.translate(Math.sin(shake * 997) * shake * cell, Math.cos(shake * 661) * shake * cell);
    DRAW[layer](ctx, input);
    ctx.restore();
  }
}

type Draw = (ctx: Ctx2D, input: RenderInput) => void;

const centre = (at: Coord, cell: number): Coord => ({ x: at.x * cell + cell / 2, y: at.y * cell + cell / 2 });

/** The painted view's sprite by name, or null in Tactical View or when it isn't loaded. */
function sprite(input: RenderInput, name: string): CanvasImageSource | null {
  return input.scene.tactical ? null : (input.sprites?.get(name) ?? null);
}

const night = (input: RenderInput): string => (input.paint.token('color-scheme') === 'dark' ? '_dark' : '');

/** The floor sprite under a tile: boards on raised ground, flagstones below, mostly plain, a few chipped or cracked. */
function floorSprite(input: RenderInput, tile: SceneTile): CanvasImageSource | null {
  const cut = [1, 1, 1, 2, 3][(tile.x * 7 + tile.y * 3) % 5];
  return sprite(input, (tile.elevation > 0 ? 'floor_high' : `floor_${cut}`) + night(input));
}

function withTexture(ctx: Ctx2D, input: RenderInput, id: TextureId, at: Coord, draw: () => void): void {
  const pattern = input.textures.get(id);
  if (!pattern) return;
  input.trace?.({ pattern: id, at });
  ctx.fillStyle = pattern;
  draw();
}

// ------------------------------------------------------------------ ground

const tileKey = (x: number, y: number): string => `${x},${y}`;

/** Shade and light stay the same in both themes: the theme's ink is pale on a dark page, and a shadow never is. */
const SHADE = '#0b0a10';
const LIGHT = '#ffffff';

/**
 * Walls stand up off the page: a lit top edge, a shadowed face where a wall
 * meets open floor below it, and a soft shadow cast onto that floor.
 */
function wallDepth(ctx: Ctx2D, input: RenderInput): void {
  const { scene, cell, paint } = input;
  const walls = new Set(scene.tiles.filter((t) => t.kind === 'wall').map((t) => tileKey(t.x, t.y)));
  for (const tile of scene.tiles) {
    if (tile.kind !== 'wall') continue;
    const x = tile.x * cell;
    const y = tile.y * cell;
    if (!walls.has(tileKey(tile.x, tile.y - 1))) {
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = LIGHT;
      ctx.fillRect(x, y, cell, Math.max(2, cell * 0.06));
    }
    if (tile.y + 1 < scene.height && !walls.has(tileKey(tile.x, tile.y + 1))) {
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = SHADE;
      ctx.fillRect(x, y + cell * 0.72, cell, cell * 0.28);
      ctx.globalAlpha = 0.22;
      ctx.fillRect(x, y + cell, cell, cell * 0.22);
      ctx.globalAlpha = 0.1;
      ctx.fillRect(x, y + cell * 1.22, cell, cell * 0.16);
    }
  }
  ctx.globalAlpha = 1;
}

const ground: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  ctx.fillStyle = paint.ground;
  ctx.fillRect(0, 0, scene.width * cell, scene.height * cell);
  for (const tile of scene.tiles) {
    const x = tile.x * cell;
    const y = tile.y * cell;
    switch (tile.kind) {
      case 'wall': {
        const wall = sprite(input, `wall${night(input)}`);
        if (wall) {
          ctx.drawImage(wall, x, y, cell, cell);
          break;
        }
        ctx.fillStyle = paint.inkSoft;
        ctx.fillRect(x, y, cell, cell);
        if (!scene.tactical) withTexture(ctx, input, 'stone', tile, () => ctx.fillRect(x, y, cell, cell));
        break;
      }
      case 'chasm': {
        const chasm = sprite(input, 'chasm');
        ctx.fillStyle = paint.ink;
        if (chasm) ctx.drawImage(chasm, x, y, cell, cell);
        else ctx.fillRect(x, y, cell, cell);
        break;
      }
      default: {
        const floor = floorSprite(input, tile);
        ctx.fillStyle = tile.elevation > 0 || tile.kind === 'fixture' ? paint.surfaceSunk : paint.surface;
        ctx.fillRect(x, y, cell, cell);
        if (floor) ctx.drawImage(floor, x, y, cell, cell);
        else if (!scene.tactical) {
          ctx.globalAlpha = 0.9;
          withTexture(ctx, input, 'vellum', tile, () => ctx.fillRect(x, y, cell, cell));
          ctx.globalAlpha = 1;
        }
        if (tile.elevation > 0) {
          // A raised tile's lip: a darker edge where it drops away.
          ctx.fillStyle = paint.ruleStrong;
          ctx.fillRect(x, y + cell - 3, cell, 3);
          ctx.fillStyle = paint.inkFaint;
          ctx.font = `600 ${Math.round(cell * 0.2)}px system-ui, sans-serif`;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(`▲${tile.elevation}`, x + cell - 3, y + cell - 5);
        }
      }
    }
    ctx.strokeStyle = paint.rule;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);

    const prop = tile.kind === 'crate' || tile.kind === 'shelf' ? sprite(input, tile.kind) : null;
    if (prop) ctx.drawImage(prop, x, y, cell, cell);
    else if (tile.kind === 'crate') {
      ctx.fillStyle = paint.inkSoft;
      ctx.fillRect(x + 5, y + 5, cell - 10, cell - 10);
      ctx.strokeStyle = paint.surface;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 7, y + 7);
      ctx.lineTo(x + cell - 7, y + cell - 7);
      ctx.moveTo(x + cell - 7, y + 7);
      ctx.lineTo(x + 7, y + cell - 7);
      ctx.stroke();
    }
    else if (tile.kind === 'shelf') {
      // Metal stacks: a frame with shelves, drawn as rails.
      ctx.fillStyle = paint.inkSoft;
      ctx.fillRect(x + 4, y + 4, cell - 8, cell - 8);
      ctx.strokeStyle = paint.surface;
      ctx.lineWidth = 1.5;
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(x + 7, y + 4 + (i * (cell - 8)) / 4);
        ctx.lineTo(x + cell - 7, y + 4 + (i * (cell - 8)) / 4);
        ctx.stroke();
      }
    }
  }
  if (!scene.tactical) wallDepth(ctx, input);
};

// ----------------------------------------------------------------- terrain

const terrain: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  for (const tile of scene.tiles) {
    const x = tile.x * cell;
    const y = tile.y * cell;
    const ground = tile.ground && sprite(input, tile.ground);
    if (ground) {
      ctx.drawImage(ground, x, y, cell, cell);
      if (tile.groundTurns !== null) {
        // A plate under the ring: the sprite may be as dark as the ink.
        ctx.fillStyle = paint.surface;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(x + 1, y + cell - 15, 14, 14);
        ctx.globalAlpha = 1;
        durationRing(ctx, paint, { x: x + 8, y: y + cell - 8 }, tile.groundTurns);
      }
    } else if (tile.ground) {
      ctx.globalAlpha = scene.tactical ? 0.5 : 0.35;
      ctx.fillStyle = groundColour(paint, tile.ground);
      ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
      ctx.globalAlpha = 1;
      withTexture(ctx, input, groundPattern(tile.ground), tile, () => ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4));
      if (tile.groundTurns !== null) durationRing(ctx, paint, { x: x + 8, y: y + cell - 8 }, tile.groundTurns);
    }
    if (tile.air) withTexture(ctx, input, airPattern(tile.air), tile, () => ctx.fillRect(x, y, cell, cell / 2));
    const fixture = tile.fixture && sprite(input, `${tile.fixture.kind}${tile.fixture.used ? '_used' : ''}`);
    if (fixture) ctx.drawImage(fixture, x + cell * 0.1, y + cell * 0.1, cell * 0.8, cell * 0.8);
    else if (tile.fixture) {
      ctx.globalAlpha = tile.fixture.used ? 0.35 : 1;
      ctx.fillStyle = paint.amber;
      ctx.font = `${Math.round(cell * 0.45)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tile.fixture.kind === 'lever' ? '⅄' : '♨', x + cell / 2, y + cell / 2 + 1);
      ctx.globalAlpha = 1;
    }
  }
};

/** §5.2: a segmented ring counting down, one segment per round left. */
function durationRing(ctx: Ctx2D, paint: Paint, at: Coord, turns: number): void {
  const segments = Math.max(0, Math.min(6, turns));
  const gap = 0.35;
  ctx.strokeStyle = paint.ink;
  ctx.lineWidth = 2;
  for (let i = 0; i < segments; i++) {
    const start = -Math.PI / 2 + (i * Math.PI * 2) / 6 + gap / 2;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 4.5, start, start + (Math.PI * 2) / 6 - gap);
    ctx.stroke();
  }
}

// -------------------------------------------------------------- structures

const structures: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  for (const tile of scene.tiles) {
    if (!tile.structure) continue;
    const x = tile.x * cell;
    const y = tile.y * cell;
    ctx.fillStyle = paint.source(tile.structure.source);
    ctx.fillRect(x + 4, y + 4, cell - 8, cell - 8);
    withTexture(ctx, input, sourcePattern(tile.structure.source), tile, () => ctx.fillRect(x + 4, y + 4, cell - 8, cell - 8));
    ctx.strokeStyle = paint.ink;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 4.5, y + 4.5, cell - 9, cell - 9);
    durationRing(ctx, paint, { x: x + cell - 9, y: y + 9 }, tile.structure.turns);
  }
};

// ---------------------------------------------------------------- lighting

/** A soft disc of light, brightest at the centre. */
function glow(ctx: Ctx2D, c: Coord, radius: number, colour: string, alpha: number): void {
  const gradient = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, radius);
  gradient.addColorStop(0, colour);
  gradient.addColorStop(1, 'transparent');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = gradient;
  ctx.fillRect(c.x - radius, c.y - radius, radius * 2, radius * 2);
}

/**
 * Light and air, painted view only: warm pools around fire, a shimmer across
 * standing water, and a vignette that pulls the eye to the middle of the page.
 * Under the units, so nothing here ever covers a unit or its health.
 */
const lighting: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  if (scene.tactical) return;
  const t = input.ambient ?? 0;
  const fire = paint.source('fire');
  for (const tile of scene.tiles) {
    const c = centre(tile, cell);
    const lit = tile.ground === 'flames' || (tile.fixture?.kind === 'brazier' && !tile.fixture.used);
    if (lit) {
      const flicker = 1 + Math.sin(t * 9 + tile.x * 3.1 + tile.y * 1.7) * 0.06 + Math.sin(t * 23 + tile.x) * 0.03;
      glow(ctx, c, cell * 1.6 * flicker, fire, 0.28);
    }
    if (tile.ground === 'puddle') {
      const phase = (t * 0.6 + (tile.x + tile.y) * 0.17) % 1;
      ctx.globalAlpha = 0.35 * Math.sin(phase * Math.PI);
      ctx.strokeStyle = LIGHT;
      ctx.lineWidth = Math.max(1, cell * 0.04);
      ctx.beginPath();
      ctx.moveTo(tile.x * cell + cell * (0.15 + phase * 0.4), tile.y * cell + cell * 0.35);
      ctx.lineTo(tile.x * cell + cell * (0.4 + phase * 0.4), tile.y * cell + cell * 0.35);
      ctx.moveTo(tile.x * cell + cell * (0.55 - phase * 0.3), tile.y * cell + cell * 0.7);
      ctx.lineTo(tile.x * cell + cell * (0.75 - phase * 0.3), tile.y * cell + cell * 0.7);
      ctx.stroke();
    }
  }
  const w = scene.width * cell;
  const h = scene.height * cell;
  const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  vignette.addColorStop(0, 'transparent');
  vignette.addColorStop(1, SHADE);
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
};

const persistents: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  for (const p of scene.persistents) {
    ctx.strokeStyle = p.kind === 'trap' ? paint.rubric : paint.amber;
    ctx.lineWidth = p.kind === 'trap' ? 2 : 1.5;
    ctx.setLineDash(p.kind === 'trap' ? [3, 3] : []);
    for (const t of p.tiles) {
      if (p.kind === 'trap') {
        const c = centre(t, cell);
        ctx.beginPath();
        ctx.arc(c.x, c.y, cell * 0.22, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(t.x * cell + 2.5, t.y * cell + 2.5, cell - 5, cell - 5);
      }
    }
    ctx.setLineDash([]);
    const first = p.tiles[0];
    if (first) durationRing(ctx, paint, { x: first.x * cell + cell - 9, y: first.y * cell + cell - 9 }, p.turns);
  }
};

// -------------------------------------------------------------- highlights

const highlights: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  const danger = dangerByTile(scene);
  for (const h of scene.highlights) {
    const x = h.at.x * cell;
    const y = h.at.y * cell;
    switch (h.tone) {
      case 'certain':
      case 'conditional':
        ctx.globalAlpha = h.tone === 'certain' ? 0.18 : 0.07;
        ctx.fillStyle = paint.lapis;
        ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = paint.lapis;
        ctx.lineWidth = 2;
        ctx.setLineDash(h.tone === 'conditional' ? [4, 3] : []);
        ctx.strokeRect(x + 2, y + 2, cell - 4, cell - 4);
        break;
      case 'reach':
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = paint.ok;
        ctx.fillRect(x + 5, y + 5, cell - 10, cell - 10);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = paint.ok;
        ctx.lineWidth = 2;
        ctx.setLineDash([2, 3]);
        ctx.strokeRect(x + 5, y + 5, cell - 10, cell - 10);
        break;
      case 'danger': {
        // §5.2: outline weight says how much damage is coming.
        const weight = 1.5 + Math.min(4, (danger.get(`${h.at.x},${h.at.y}`) ?? 0) / 3);
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = paint.rubric;
        ctx.fillRect(x + 3, y + 3, cell - 6, cell - 6);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = paint.rubric;
        ctx.lineWidth = weight;
        ctx.setLineDash([6, 3]);
        ctx.strokeRect(x + 3, y + 3, cell - 6, cell - 6);
        break;
      }
    }
    ctx.setLineDash([]);
  }
};

const path: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  if (!scene.path || scene.path.length === 0) return;
  const me = scene.units.find((u) => u.team === 'player');
  const points = [...(me ? [me] : []), ...scene.path].map((c) => centre(c, cell));
  ctx.strokeStyle = paint.ok;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.setLineDash([1, 6]);
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
};

// ------------------------------------------------------------------- units

const units: Draw = (ctx, input) => {
  const { scene, frame } = input;
  for (const ghost of frame?.ghosts ?? []) {
    input.trace?.({ unit: ghost.unit.id, ghost: true });
    // The fallen sink into a spreading blot of ink.
    const gone = 1 - ghost.alpha;
    const c = centre(ghost.unit, input.cell);
    ctx.globalAlpha = 0.7 * Math.min(1, gone * 2);
    ctx.fillStyle = SHADE;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + input.cell * 0.28, input.cell * (0.15 + gone * 0.3), input.cell * (0.06 + gone * 0.1), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = ghost.alpha;
    drawUnit(ctx, input, ghost.unit, { x: ghost.unit.x, y: ghost.unit.y + gone * 0.25 });
    ctx.globalAlpha = 1;
  }
  for (const unit of scene.units) {
    input.trace?.({ unit: unit.id, ghost: false });
    drawUnit(ctx, input, unit, frame?.positions.get(unit.id) ?? unit);
  }
};

function drawUnit(ctx: Ctx2D, input: RenderInput, unit: SceneUnit, at: Coord): void {
  const { cell, paint, scene } = input;
  const c = centre(at, cell);
  const r = cell * 0.32;
  const body = unit.team === 'player' ? paint.lapis : unit.team === 'hostile' ? paint.ink : paint.amber;

  const image = sprite(input, unitSprite(unit.name));
  if (image) {
    // A cast shadow, then a pool of team colour at its feet so sides read at a glance, then the sprite.
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * 0.45;
    ctx.fillStyle = SHADE;
    ctx.beginPath();
    ctx.ellipse(c.x + r * 0.12, c.y + r * 1.02, r * 1.05, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha * 0.45;
    ctx.fillStyle = unit.team === 'hostile' ? paint.rubric : body;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + r * 0.95, r * 0.95, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha;
    const size = cell * 0.9;
    const flash = input.frame?.hits.get(unit.id) ?? 0;
    if (flash > 0) ctx.filter = `brightness(${1 + flash * 2.5}) saturate(${1 - flash})`;
    ctx.drawImage(image, c.x - size / 2, c.y - size / 2 - cell * 0.04 - breath(input, unit), size, size);
    if (flash > 0) ctx.filter = 'none';
  } else if (scene.tactical) {
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = paint.surface;
    ctx.font = `600 ${Math.round(cell * 0.32)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(unit.glyph, c.x, c.y + 1);
  } else {
    silhouette(ctx, unit.name, c, r, body, paint.surface);
  }

  if (unit.facing) {
    ctx.strokeStyle = paint.amber;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(c.x + unit.facing.dx * r * 0.6, c.y + unit.facing.dy * r * 0.6);
    ctx.lineTo(c.x + unit.facing.dx * r * 1.25, c.y + unit.facing.dy * r * 1.25);
    ctx.stroke();
  }

  const x = at.x * cell;
  const y = at.y * cell;
  healthPips(ctx, paint, unit, x, y, cell);

  if (unit.statuses.length > 0) {
    ctx.fillStyle = paint.ink;
    ctx.font = `${Math.round(cell * 0.19)}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(unit.statuses.map((s) => STATUS_NAMES[s as keyof typeof STATUS_NAMES]?.slice(0, 3) ?? s).join(' '), x + 3, y + 2);
  }

  const forecast = scene.forecasts.find((f) => f.unit === unit.id);
  if (forecast && forecast.damage > 0) {
    ctx.fillStyle = forecast.friendly ? paint.rubric : paint.lapis;
    ctx.font = `700 ${Math.round(cell * 0.26)}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`−${forecast.damage}`, x + cell - 3, y + 2);
  }
}

/** The idle bob, in pixels: each unit breathes on its own phase. Still without the ambient clock. */
function breath(input: RenderInput, unit: SceneUnit): number {
  if (input.ambient == null || input.scene.tactical) return 0;
  return Math.round((Math.sin(input.ambient * 2.2 + unit.id * 1.9) + 1) * input.cell * 0.018);
}

/** Pips under the unit, one per share of its health, on a dark plate; amber below half, red below a quarter. */
const MAX_PIPS = 10;
export function healthPips(ctx: Ctx2D, paint: Paint, unit: SceneUnit, x: number, y: number, cell: number): void {
  const pips = Math.min(MAX_PIPS, unit.maxHp);
  const share = unit.maxHp / pips;
  const filled = Math.ceil(Math.max(0, unit.hp) / share - 1e-9);
  const ratio = unit.hp / unit.maxHp;
  const width = cell - 10;
  const gap = 1;
  const pip = (width - gap * (pips - 1)) / pips;
  const top = y + cell - 6;
  ctx.fillStyle = SHADE;
  ctx.globalAlpha = 0.7;
  ctx.fillRect(x + 4, top - 1, width + 2, 5);
  ctx.globalAlpha = 1;
  for (let i = 0; i < pips; i++) {
    ctx.fillStyle = i < filled ? (ratio <= 0.25 ? paint.rubric : ratio <= 0.5 ? paint.amber : paint.ok) : paint.ruleStrong;
    ctx.fillRect(x + 5 + i * (pip + gap), top, pip, 3);
  }
}

/**
 * Woodcut silhouettes (§5.2): one shape per kind of unit, so a board reads by
 * outline before colour. Solid fill, a pale cut line for the carving.
 */
function silhouette(ctx: Ctx2D, name: string, c: Coord, r: number, fill: string, cut: string): void {
  ctx.fillStyle = fill;
  ctx.strokeStyle = cut;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  switch (name) {
    case 'Apostate':
      // Hooded figure: a cowl over a flaring robe.
      ctx.arc(c.x, c.y - r * 0.45, r * 0.42, Math.PI, 0);
      ctx.lineTo(c.x + r * 0.75, c.y + r);
      ctx.lineTo(c.x - r * 0.75, c.y + r);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(c.x, c.y - r * 0.2);
      ctx.lineTo(c.x, c.y + r * 0.9);
      ctx.stroke();
      return;
    case 'Inkling':
      // A blot with drips.
      ctx.ellipse(c.x, c.y - r * 0.1, r * 0.8, r * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      for (const dx of [-0.45, 0, 0.45]) {
        ctx.moveTo(c.x + dx * r, c.y + r * 0.3);
        ctx.arc(c.x + dx * r, c.y + r * 0.62, r * 0.14, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c.x - r * 0.25, c.y - r * 0.2, r * 0.1, 0, Math.PI * 2);
      ctx.arc(c.x + r * 0.25, c.y - r * 0.2, r * 0.1, 0, Math.PI * 2);
      ctx.stroke();
      return;
    case 'Tide Acolyte':
      // Robed, with a staff and a wave at its hem.
      ctx.arc(c.x - r * 0.1, c.y - r * 0.55, r * 0.28, 0, Math.PI * 2);
      ctx.moveTo(c.x - r * 0.5, c.y + r);
      ctx.lineTo(c.x - r * 0.1, c.y - r * 0.25);
      ctx.lineTo(c.x + r * 0.35, c.y + r);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(c.x + r * 0.6, c.y - r);
      ctx.lineTo(c.x + r * 0.6, c.y + r);
      ctx.strokeStyle = fill;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = cut;
      ctx.lineWidth = 1.5;
      ctx.moveTo(c.x - r * 0.4, c.y + r * 0.7);
      ctx.quadraticCurveTo(c.x - r * 0.1, c.y + r * 0.45, c.x + r * 0.25, c.y + r * 0.7);
      ctx.stroke();
      return;
    case 'Archivist Sentinel':
      // A helm over a tower shield.
      ctx.rect(c.x - r * 0.7, c.y - r * 0.35, r * 1.4, r * 1.3);
      ctx.moveTo(c.x - r * 0.45, c.y - r * 0.35);
      ctx.arc(c.x, c.y - r * 0.35, r * 0.45, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(c.x - r * 0.35, c.y - r * 0.55);
      ctx.lineTo(c.x + r * 0.35, c.y - r * 0.55);
      ctx.moveTo(c.x, c.y - r * 0.1);
      ctx.lineTo(c.x, c.y + r * 0.8);
      ctx.stroke();
      return;
    case 'Bound Tome':
    case 'Drowned Lexicon': {
      // A book with a clasp; the Warden's lies open with an eye.
      const s = name === 'Drowned Lexicon' ? 1.15 : 0.85;
      ctx.rect(c.x - r * s, c.y - r * 0.7 * s, r * 2 * s, r * 1.4 * s);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(c.x, c.y - r * 0.7 * s);
      ctx.lineTo(c.x, c.y + r * 0.7 * s);
      ctx.stroke();
      if (name === 'Drowned Lexicon') {
        ctx.beginPath();
        ctx.ellipse(c.x - r * 0.55, c.y, r * 0.3, r * 0.17, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(c.x + r * 0.55, c.y - r * 0.12, r * 0.3, r * 0.24);
      }
      return;
    }
    case 'Reliquary':
      // A lectern: a slanted top on a stem.
      ctx.moveTo(c.x - r * 0.8, c.y - r * 0.2);
      ctx.lineTo(c.x + r * 0.8, c.y - r * 0.7);
      ctx.lineTo(c.x + r * 0.8, c.y - r * 0.2);
      ctx.lineTo(c.x + r * 0.15, c.y);
      ctx.lineTo(c.x + r * 0.15, c.y + r * 0.8);
      ctx.lineTo(c.x + r * 0.6, c.y + r);
      ctx.lineTo(c.x - r * 0.6, c.y + r);
      ctx.lineTo(c.x - r * 0.15, c.y + r * 0.8);
      ctx.lineTo(c.x - r * 0.15, c.y);
      ctx.closePath();
      ctx.fill();
      return;
    default:
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fill();
      return;
  }
}

// ----------------------------------------------------------------- intents

const intents: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  for (const intent of scene.intents) {
    const from = centre(intent.from, cell);
    if (intent.moveTo) {
      const to = centre(intent.moveTo, cell);
      ctx.strokeStyle = paint.rubric;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (scene.tactical) {
      // Tactical View: an arrow from each enemy to where it will hit, with the number.
      const target = intent.affected[intent.affected.length - 1];
      if (target) {
        const to = centre(target, cell);
        ctx.strokeStyle = paint.rubric;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        ctx.lineTo(to.x - 7 * Math.cos(angle - 0.4), to.y - 7 * Math.sin(angle - 0.4));
        ctx.moveTo(to.x, to.y);
        ctx.lineTo(to.x - 7 * Math.cos(angle + 0.4), to.y - 7 * Math.sin(angle + 0.4));
        ctx.stroke();
        if (intent.damage > 0) {
          ctx.fillStyle = paint.rubric;
          ctx.font = `700 ${Math.round(cell * 0.28)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(String(intent.damage), (from.x + to.x) / 2, (from.y + to.y) / 2 - 2);
        }
      }
    }
    const badge = { x: intent.from.x * cell + 9, y: intent.from.y * cell + 9 };
    ctx.fillStyle = paint.rubric;
    ctx.beginPath();
    ctx.arc(badge.x, badge.y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = paint.surface;
    ctx.font = `700 ${Math.round(cell * 0.23)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(intent.order), badge.x, badge.y + 0.5);
    if (intent.mark) {
      ctx.fillStyle = paint.rubric;
      ctx.font = `${Math.round(cell * 0.26)}px system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(intent.mark === 'lock_on' ? '⌖' : intent.mark === 'channel' ? '⧗' : '⧗!', intent.from.x * cell + cell - 3, intent.from.y * cell + 2);
    }
  }
};

// ----------------------------------------------------------------- effects

const effects: Draw = (ctx, input) => {
  for (const mark of input.frame?.marks ?? []) drawMark(ctx, input, mark, input.frame!.motion);
};

function drawMark(ctx: Ctx2D, input: RenderInput, mark: Mark, motion: boolean): void {
  const { cell, paint } = input;
  const colour = (source: string | null): string => (source ? paint.source(source) : paint.ink);
  switch (mark.kind) {
    case 'cast': {
      const c = centre(mark.at, cell);
      ctx.strokeStyle = paint.lapis;
      ctx.globalAlpha = 1 - mark.progress;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, cell * (0.3 + mark.progress * 0.3), 0, Math.PI * 2);
      ctx.stroke();
      return;
    }
    case 'travel': {
      // Ink bleeding along the line of flight, its head where the spell is now.
      const a = centre(mark.from, cell);
      const b = centre(mark.to, cell);
      const head = { x: a.x + (b.x - a.x) * mark.progress, y: a.y + (b.y - a.y) * mark.progress };
      ctx.strokeStyle = colour(mark.source);
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(head.x, head.y);
      ctx.stroke();
      if (motion) trail(ctx, input, mark, a, b);
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = colour(mark.source);
      ctx.beginPath();
      ctx.arc(head.x, head.y, cell * 0.12, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    case 'impact':
      ctx.fillStyle = colour(mark.source);
      ctx.globalAlpha = motion ? 0.45 * (1 - mark.progress) : 0.3;
      for (const t of mark.tiles) ctx.fillRect(t.x * cell + 1, t.y * cell + 1, cell - 2, cell - 2);
      return;
    case 'pulse': {
      const c = centre(mark.at, cell);
      ctx.strokeStyle = paint.amber;
      ctx.lineWidth = 2;
      ctx.globalAlpha = motion ? 1 - mark.progress : 0.8;
      ctx.strokeRect(c.x - cell / 2 + 2, c.y - cell / 2 + 2, cell - 4, cell - 4);
      return;
    }
    case 'popup': {
      const c = centre(mark.at, cell);
      const rise = motion ? mark.progress * cell * 0.45 : 0;
      ctx.globalAlpha = motion ? 1 - Math.max(0, mark.progress - 0.6) / 0.4 : 1;
      ctx.font = `700 ${Math.round(cell * (mark.tone === 'status' ? 0.24 : 0.34))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = paint.surface;
      const y = c.y - cell * 0.3 - rise;
      ctx.strokeText(mark.text, c.x, y);
      ctx.fillStyle = mark.tone === 'damage' ? paint.rubric : mark.tone === 'heal' ? paint.ok : paint.inkSoft;
      ctx.fillText(mark.text, c.x, y);
      return;
    }
  }
}

/**
 * A spell's wake, in its Source's own shape (§5.2: Source owns colour and
 * pattern): embers for Fire, flakes for Frost, sparks for Lightning, droplets
 * for Water, chips for Stone, dots for the rest. Drawn behind the head.
 */
const TRAIL_BITS = 7;
function trail(ctx: Ctx2D, input: RenderInput, mark: Extract<Mark, { kind: 'travel' }>, a: Coord, b: Coord): void {
  const { cell, paint } = input;
  ctx.fillStyle = mark.source ? paint.source(mark.source) : paint.ink;
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = Math.max(1, cell * 0.03);
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = -(b.y - a.y) / length;
  const ny = (b.x - a.x) / length;
  for (let i = 1; i <= TRAIL_BITS; i++) {
    const k = mark.progress - i * 0.035;
    if (k <= 0) break;
    const sway = Math.sin(i * 2.7 + mark.progress * 20) * cell * 0.12;
    const px = a.x + (b.x - a.x) * k + nx * sway;
    const py = a.y + (b.y - a.y) * k + ny * sway;
    const s = cell * 0.07 * (1 - i / (TRAIL_BITS + 2));
    ctx.globalAlpha = 0.85 * (1 - i / (TRAIL_BITS + 1));
    ctx.beginPath();
    switch (mark.source) {
      case 'fire':
        ctx.moveTo(px, py - s * 1.6);
        ctx.lineTo(px + s, py + s);
        ctx.lineTo(px - s, py + s);
        ctx.closePath();
        ctx.fill();
        break;
      case 'frost':
        ctx.moveTo(px - s, py);
        ctx.lineTo(px + s, py);
        ctx.moveTo(px, py - s);
        ctx.lineTo(px, py + s);
        ctx.stroke();
        break;
      case 'lightning':
        ctx.moveTo(px - s, py - s);
        ctx.lineTo(px + s * 0.2, py);
        ctx.lineTo(px - s * 0.2, py);
        ctx.lineTo(px + s, py + s);
        ctx.stroke();
        break;
      case 'stone':
        ctx.rect(px - s * 0.8, py - s * 0.8, s * 1.6, s * 1.6);
        ctx.fill();
        break;
      case 'water':
        ctx.ellipse(px, py, s * 0.8, s * 1.2, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      default:
        ctx.arc(px, py, s, 0, Math.PI * 2);
        ctx.fill();
    }
  }
}

const cursor: Draw = (ctx, input) => {
  const { scene, cell, paint } = input;
  ctx.strokeStyle = paint.ink;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(scene.cursor.x * cell + 1.5, scene.cursor.y * cell + 1.5, cell - 3, cell - 3);
};

const DRAW: Readonly<Record<Layer, Draw>> = { ground, terrain, structures, lighting, persistents, highlights, path, units, intents, effects, cursor };
