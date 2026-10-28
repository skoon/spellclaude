import type { PatternId } from './motifs';
import type { Paint } from './paint';

/**
 * Procedural textures, generated once per theme: the vellum grain under the
 * board and one motif per terrain and Source — the same motifs as the legend,
 * so a swatch and a tile always match. No image assets.
 */

export type TextureId = PatternId | 'vellum' | 'stone';

export type Textures = ReadonlyMap<TextureId, CanvasPattern | null>;

type MotifContext = Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'arc' | 'quadraticCurveTo' | 'rect' | 'stroke' | 'fill' | 'fillRect' | 'closePath'> & {
  strokeStyle: CanvasRenderingContext2D['strokeStyle'];
  fillStyle: CanvasRenderingContext2D['fillStyle'];
  lineWidth: number;
  globalAlpha: number;
};

interface Motif {
  readonly size: number;
  readonly draw: (ctx: MotifContext, paint: Paint) => void;
}

const line = (ctx: MotifContext, points: readonly [number, number][]): void => {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
};

const MOTIFS: Readonly<Record<TextureId, Motif>> = {
  ripple: { size: 12, draw: (c) => (c.beginPath(), c.arc(6, 6, 3.5, 0, Math.PI * 2), c.stroke()) },
  crosshatch: { size: 8, draw: (c) => (line(c, [[0, 0], [8, 8]]), line(c, [[8, 0], [0, 8]])) },
  triangles: { size: 10, draw: (c) => (c.beginPath(), c.moveTo(1, 8), c.lineTo(5, 2), c.lineTo(9, 8), c.closePath(), c.stroke()) },
  zigzag: { size: 10, draw: (c) => line(c, [[0, 7], [3, 3], [6, 7], [9, 3]]) },
  blocks: { size: 10, draw: (c) => (c.beginPath(), c.rect(1.5, 1.5, 7, 7), c.stroke()) },
  sheen: { size: 10, draw: (c) => (c.beginPath(), c.moveTo(0, 5), c.quadraticCurveTo(2.5, 2, 5, 5), c.quadraticCurveTo(7.5, 8, 10, 5), c.stroke()) },
  dots: { size: 6, draw: (c, p) => ((c.fillStyle = p.ink), c.beginPath(), c.arc(3, 3, 1.4, 0, Math.PI * 2), c.fill()) },
  grid: { size: 8, draw: (c) => (line(c, [[0, 0], [8, 0]]), line(c, [[0, 0], [0, 8]])) },
  bars: { size: 6, draw: (c) => ((c.lineWidth = 2), line(c, [[3, 0], [3, 6]])) },
  hatch: { size: 6, draw: (c) => (line(c, [[0, 6], [6, 0]]), line(c, [[-1, 1], [1, -1]])) },
  waves: {
    size: 12,
    draw: (c) => {
      c.beginPath();
      c.moveTo(0, 4);
      c.quadraticCurveTo(3, 1, 6, 4);
      c.quadraticCurveTo(9, 7, 12, 4);
      c.moveTo(0, 10);
      c.quadraticCurveTo(3, 7, 6, 10);
      c.quadraticCurveTo(9, 13, 12, 10);
      c.stroke();
    },
  },
  chevrons: { size: 10, draw: (c) => line(c, [[2, 2], [6, 5], [2, 8]]) },
  // Vellum: faint fibres and speckle from a fixed sequence, so every board looks the same.
  vellum: {
    size: 96,
    draw: (c, p) => {
      let seed = 7;
      const next = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      c.fillStyle = p.inkFaint;
      for (let i = 0; i < 140; i++) {
        c.globalAlpha = 0.05 + next() * 0.08;
        c.fillRect(next() * 96, next() * 96, 1, 1);
      }
      c.strokeStyle = p.inkFaint;
      for (let i = 0; i < 10; i++) {
        c.globalAlpha = 0.05;
        const x = next() * 96;
        const y = next() * 96;
        line(c, [[x, y], [x + 6 + next() * 10, y + (next() - 0.5) * 4]]);
      }
      c.globalAlpha = 1;
    },
  },
  // Dressed stone for walls.
  stone: {
    size: 22,
    draw: (c) => {
      line(c, [[0, 0.5], [22, 0.5]]);
      line(c, [[0, 11.5], [22, 11.5]]);
      line(c, [[6.5, 0], [6.5, 11]]);
      line(c, [[17.5, 11], [17.5, 22]]);
    },
  },
};

export const TEXTURE_IDS = Object.keys(MOTIFS) as TextureId[];

/**
 * Draw every motif onto a small canvas and turn it into a repeating pattern
 * for `target`. `canvasFor` makes the scratch canvases (the document's, or a
 * test's).
 */
export function makeTextures(target: Pick<CanvasRenderingContext2D, 'createPattern'>, paint: Paint, canvasFor: (size: number) => HTMLCanvasElement): Textures {
  const out = new Map<TextureId, CanvasPattern | null>();
  for (const id of TEXTURE_IDS) {
    const motif = MOTIFS[id];
    const canvas = canvasFor(motif.size);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('A 2D canvas context is required to draw the board');
    ctx.strokeStyle = paint.ink;
    ctx.lineWidth = 1.1;
    ctx.globalAlpha = id === 'vellum' ? 1 : 0.55;
    motif.draw(ctx, paint);
    out.set(id, target.createPattern(canvas, 'repeat'));
  }
  return out;
}
