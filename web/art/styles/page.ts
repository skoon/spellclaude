import { DEFAULT_SET } from '../../features/board/sprites';
import type { Style } from './styles';

/**
 * The review page for the sprite sets, written to public/art/styles/index.html
 * and served by the dev server at /art/styles/index.html. Each set gets a small
 * room drawn the way the board draws it, its cast on its own floor, and its
 * tiles; the game's original pixel art comes first, for comparison.
 */

interface PageSet {
  readonly id: string;
  readonly name: string;
  readonly brief: string;
  readonly size: number;
  readonly smooth: boolean;
  /** Where this set's PNGs are, relative to the review page. */
  readonly base: string;
}

const ORIGINAL: PageSet = {
  id: 'original',
  name: 'Original pixel art',
  brief: 'The game\'s first sprites, for comparison: 16 pixels, hand-placed, with a one-pixel black outline.',
  size: 16,
  smooth: false,
  base: '../sprites/',
};

/** `version` goes on every image address, so a rebuild is never hidden behind the browser's cache. */
export function reviewPage(styles: readonly Style[], version: string): string {
  const sets: PageSet[] = [ORIGINAL, ...styles.map((s) => ({ id: s.id, name: s.name, brief: s.brief, size: s.size, smooth: s.smooth, base: `${s.id}/` }))];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Sprite Takes</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IM+Fell+English:ital@0;1&family=IBM+Plex+Sans:wght@400;500;600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap">
<style>
:root {
  --ground: #eef0eb; --surface: #f7f8f4; --surface-sunk: #e4e8e1;
  --ink: #1c232d; --ink-soft: #4a5463; --ink-faint: #7a8492;
  --rule: #cfd4cb; --rule-strong: #aab1a6;
  --lapis: #2c4e9e; --lapis-wash: #dfe6f3; --rubric: #a3302a; --amber: #9a6a00;
  --display: 'IM Fell English', 'Iowan Old Style', Georgia, serif;
  --serif: 'Source Serif 4', 'Iowan Old Style', Georgia, serif;
  --sans: 'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) {
    --ground: #141922; --surface: #1a202b; --surface-sunk: #10151d;
    --ink: #dde2e9; --ink-soft: #9aa5b5; --ink-faint: #6c7686;
    --rule: #2b3340; --rule-strong: #3d4757;
    --lapis: #8aa6ee; --lapis-wash: #1f2a44; --rubric: #e07a6f; --amber: #d9a83a;
    color-scheme: dark;
  }
}
:root[data-theme='dark'] {
  --ground: #141922; --surface: #1a202b; --surface-sunk: #10151d;
  --ink: #dde2e9; --ink-soft: #9aa5b5; --ink-faint: #6c7686;
  --rule: #2b3340; --rule-strong: #3d4757;
  --lapis: #8aa6ee; --lapis-wash: #1f2a44; --rubric: #e07a6f; --amber: #d9a83a;
  color-scheme: dark;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--ground); color: var(--ink); font: 15px/1.55 var(--serif); }
.page { max-width: 1180px; margin: 0 auto; padding-inline: 16px; padding-block: 32px 64px; display: grid; gap: 40px; }
header { display: grid; gap: 12px; }
h1 { font: 400 34px/1.1 var(--display); margin: 0; text-wrap: balance; }
h2 { font: 400 26px/1.15 var(--display); margin: 0; }
.lead { margin: 0; max-width: 64ch; color: var(--ink-soft); font-size: 17px; }
.controls { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; font: 500 13px var(--sans); }
.segmented { display: inline-flex; border: 1px solid var(--rule-strong); border-radius: 4px; overflow: hidden; }
.segmented button { font: inherit; color: var(--ink-soft); background: var(--surface); border: 0; padding: 6px 12px; cursor: pointer; }
.segmented button + button { border-left: 1px solid var(--rule-strong); }
.segmented button[aria-pressed='true'] { background: var(--lapis); color: var(--surface); }
.segmented button:focus-visible, a:focus-visible { outline: 2px solid var(--lapis); outline-offset: 2px; }
.label { font: 600 11px var(--sans); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-faint); }
section.set { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); gap: 24px 32px; padding-top: 28px; border-top: 1px solid var(--rule); }
.about { display: grid; gap: 12px; align-content: start; }
.about p { margin: 0; color: var(--ink-soft); max-width: 52ch; }
.meta { display: flex; gap: 8px; flex-wrap: wrap; }
.tag { font: 500 12px var(--sans); padding: 2px 8px; border-radius: 999px; background: var(--surface-sunk); color: var(--ink-soft); }
.try { justify-self: start; font: 600 13px var(--sans); color: var(--lapis); text-decoration: none; border: 1px solid currentColor; border-radius: 4px; padding: 6px 12px; }
.try:hover { background: var(--lapis-wash); }
.room { width: 100%; max-width: 100%; height: auto; border: 6px solid #7a5a2a; border-radius: 3px; box-shadow: inset 0 0 0 1px #d9ab3a, 0 1px 0 var(--rule-strong); background: var(--surface-sunk); }
.strips { grid-column: 1 / -1; display: grid; gap: 12px; }
.strip { display: flex; flex-wrap: wrap; gap: 10px; }
figure { margin: 0; display: grid; gap: 4px; justify-items: center; }
figure canvas { border-radius: 3px; }
figcaption { font: 12px var(--sans); color: var(--ink-faint); max-width: 96px; text-align: center; }
.pixel { image-rendering: pixelated; }
@media (max-width: 760px) { section.set { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<main class="page">
  <header>
    <h1>Five takes on the board's sprites</h1>
    <p class="lead">The game draws the illuminated woodcut. The other takes stay here to compare, and each can still be tried on the board. Each one redraws the whole cast, the fixtures, the floor and the terrain; a small room shows them together the way the board draws them, with shadow and team colour underfoot and units at nine-tenths of a square.</p>
    <div class="controls">
      <span class="label" id="time-label">Floors</span>
      <div class="segmented" role="group" aria-labelledby="time-label">
        <button type="button" id="time-day" aria-pressed="true">Light theme</button>
        <button type="button" id="time-night" aria-pressed="false">Dark theme</button>
      </div>
      <span class="label" id="cell-label">Square size</span>
      <div class="segmented" role="group" aria-labelledby="cell-label">
        <button type="button" id="cell-48" aria-pressed="false">48 px</button>
        <button type="button" id="cell-64" aria-pressed="true">64 px</button>
        <button type="button" id="cell-80" aria-pressed="false">80 px</button>
      </div>
    </div>
  </header>
  <div id="sets"></div>
</main>
<script>
const SETS = ${JSON.stringify(sets)};
const DEFAULT_SET = ${JSON.stringify(DEFAULT_SET)};
const VERSION = ${JSON.stringify(version)};
const UNITS = [
  ['apostate', 'Apostate', 'player'], ['inkling', 'Inkling', 'hostile'], ['tide_acolyte', 'Tide Acolyte', 'hostile'],
  ['archivist_sentinel', 'Archivist Sentinel', 'hostile'], ['bound_tome', 'Bound Tome', 'hostile'],
  ['drowned_lexicon', 'Drowned Lexicon', 'hostile'], ['reliquary', 'Reliquary', 'neutral'], ['dummy', 'Dummy', 'neutral'],
];
const TERRAIN = ['flames', 'puddle', 'ice', 'charged', 'rubble', 'oil', 'ink', 'grate', 'curtain'];
const TILES = ['floor_1', 'floor_2', 'floor_3', 'floor_high', 'wall', 'chasm', 'crate', 'shelf', ...TERRAIN, 'brazier', 'brazier_used', 'lever', 'lever_used'];
const OVER_FLOOR = new Set([...TERRAIN, 'brazier', 'brazier_used', 'lever', 'lever_used']);
// The room: W wall, S shelf, C crate, h raised boards, x chasm, b brazier, l lever; lower case is terrain; capitals are units.
const ROOM = [
  'WWWWWWWWWW',
  'WS.rbu.hhW',
  'W.A.f.OhXW',
  'WDlpkIc.RW',
  'WCgTixoG.W',
  'WWWWWWWWWW',
];
const TERRAIN_AT = { f: 'flames', p: 'puddle', i: 'ice', c: 'charged', r: 'rubble', o: 'oil', k: 'ink', g: 'grate', u: 'curtain' };
const UNIT_AT = { A: 'apostate', I: 'inkling', T: 'tide_acolyte', G: 'archivist_sentinel', O: 'bound_tome', X: 'drowned_lexicon', R: 'reliquary', D: 'dummy' };
const TEAM = Object.fromEntries(UNITS.map(([name, , team]) => [name, team]));
const POOL = { player: '#2c4e9e', hostile: '#a3302a', neutral: '#9a6a00' };

let night = matchMedia('(prefers-color-scheme: dark)').matches;
let cell = 64;
const images = new Map();

function image(set, name) {
  const src = set.base + name + '.png?v=' + VERSION;
  if (!images.has(src)) {
    images.set(src, new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Missing sprite ' + src));
      img.src = src;
    }));
  }
  return images.get(src);
}

const dark = (name) => (night && /^(floor_\\d|floor_high|wall)$/.test(name) ? name + '_dark' : name);

function canvas(width, height, set, label) {
  const c = document.createElement('canvas');
  const ratio = devicePixelRatio || 1;
  c.width = Math.round(width * ratio);
  c.height = Math.round(height * ratio);
  c.style.width = width + 'px';
  if (!set.smooth) c.classList.add('pixel');
  if (label) { c.setAttribute('role', 'img'); c.setAttribute('aria-label', label); }
  const ctx = c.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.imageSmoothingEnabled = set.smooth;
  ctx.imageSmoothingQuality = 'high';
  return [c, ctx];
}

function floorAt(x, y) { return 'floor_' + [1, 1, 1, 2, 3][(x * 7 + y * 3) % 5]; }

function drawUnit(ctx, img, name, cx, cy, size) {
  const r = size * 0.32;
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = '#0b0a10';
  ctx.beginPath(); ctx.ellipse(cx + r * 0.12, cy + r * 1.02, r * 1.05, r * 0.36, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = POOL[TEAM[name]];
  ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.95, r * 0.95, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  const s = size * 0.9;
  ctx.drawImage(img, cx - s / 2, cy - s / 2 - size * 0.04, s, s);
}

async function room(set) {
  const w = ROOM[0].length, h = ROOM.length;
  const [c, ctx] = canvas(w * cell, h * cell, set, set.name + ': a sample room with the whole cast');
  c.className += ' room';
  const get = (name) => image(set, dark(name));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = ROOM[y][x];
      const px = x * cell, py = y * cell;
      if (ch === 'W') { ctx.drawImage(await get('wall'), px, py, cell, cell); continue; }
      if (ch === 'x') { ctx.drawImage(await get('chasm'), px, py, cell, cell); continue; }
      ctx.drawImage(await get(ch === 'h' || (ch === 'X' && ROOM[y][x - 1] === 'h') ? 'floor_high' : floorAt(x, y)), px, py, cell, cell);
      if (ch === 'S') ctx.drawImage(await get('shelf'), px, py, cell, cell);
      if (ch === 'C') ctx.drawImage(await get('crate'), px, py, cell, cell);
      if (TERRAIN_AT[ch]) ctx.drawImage(await get(TERRAIN_AT[ch]), px, py, cell, cell);
      if (ch === 'b') ctx.drawImage(await get('brazier'), px + cell * 0.1, py + cell * 0.1, cell * 0.8, cell * 0.8);
      if (ch === 'l') ctx.drawImage(await get('lever'), px + cell * 0.1, py + cell * 0.1, cell * 0.8, cell * 0.8);
    }
  }
  // Walls cast a short shadow onto the floor below them, as on the board.
  ctx.fillStyle = 'rgba(11, 10, 16, 0.28)';
  for (let x = 1; x < w - 1; x++) ctx.fillRect(x * cell, cell, cell, cell * 0.12);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const name = UNIT_AT[ROOM[y][x]];
      if (name) drawUnit(ctx, await get(name), name, x * cell + cell / 2, y * cell + cell / 2, cell);
    }
  }
  return c;
}

async function cast(set) {
  const strip = document.createElement('div');
  strip.className = 'strip';
  const size = Math.round(cell * 1.5);
  for (const [name, title] of UNITS) {
    const [c, ctx] = canvas(size, size, set, set.name + ' ' + title);
    ctx.drawImage(await image(set, dark('floor_1')), 0, 0, size, size);
    drawUnit(ctx, await image(set, name), name, size / 2, size / 2, size);
    const fig = document.createElement('figure');
    const cap = document.createElement('figcaption');
    cap.textContent = title;
    fig.append(c, cap);
    strip.append(fig);
  }
  return strip;
}

async function tiles(set) {
  const strip = document.createElement('div');
  strip.className = 'strip';
  for (const name of TILES) {
    const [c, ctx] = canvas(cell, cell, set, set.name + ' ' + name.replace(/_/g, ' '));
    if (OVER_FLOOR.has(name)) ctx.drawImage(await image(set, dark('floor_1')), 0, 0, cell, cell);
    const inset = name.startsWith('brazier') || name.startsWith('lever') ? cell * 0.1 : 0;
    ctx.drawImage(await image(set, dark(name)), inset, inset, cell - inset * 2, cell - inset * 2);
    const fig = document.createElement('figure');
    const cap = document.createElement('figcaption');
    cap.textContent = name.replace(/_/g, ' ');
    fig.append(c, cap);
    strip.append(fig);
  }
  return strip;
}

async function render() {
  const host = document.getElementById('sets');
  const sections = await Promise.all(SETS.map(async (set) => {
    const section = document.createElement('section');
    section.className = 'set';
    section.id = set.id;
    const about = document.createElement('div');
    about.className = 'about';
    const kind = set.smooth ? 'painted, drawn smooth' : 'pixel art, drawn crisp';
    about.innerHTML = '<h2></h2><div class="meta"><span class="tag"></span><span class="tag"></span></div><p></p>';
    about.querySelector('h2').textContent = set.name;
    const [sizeTag, kindTag] = about.querySelectorAll('.tag');
    sizeTag.textContent = set.size + ' px';
    kindTag.textContent = kind;
    about.querySelector('p').textContent = set.brief;
    const tryIt = document.createElement('a');
    tryIt.className = 'try';
    tryIt.href = set.id === DEFAULT_SET ? '../../' : '../../?sprites=' + set.id;
    tryIt.textContent = set.id === DEFAULT_SET ? 'Open the game (its sprites)' : 'Try ' + set.name + ' on the board';
    about.append(tryIt);
    const strips = document.createElement('div');
    strips.className = 'strips';
    const castLabel = document.createElement('div');
    castLabel.className = 'label';
    castLabel.textContent = 'Cast';
    const tileLabel = document.createElement('div');
    tileLabel.className = 'label';
    tileLabel.textContent = 'Tiles and fixtures';
    strips.append(castLabel, await cast(set), tileLabel, await tiles(set));
    section.append(about, await room(set), strips);
    return section;
  }));
  host.replaceChildren(...sections);
}

function press(group, id) {
  for (const b of document.querySelectorAll('[id^="' + group + '-"]')) b.setAttribute('aria-pressed', String(b.id === id));
}

document.getElementById('time-day').addEventListener('click', () => { night = false; document.documentElement.dataset.theme = 'light'; press('time', 'time-day'); render(); });
document.getElementById('time-night').addEventListener('click', () => { night = true; document.documentElement.dataset.theme = 'dark'; press('time', 'time-night'); render(); });
for (const size of [48, 64, 80]) document.getElementById('cell-' + size).addEventListener('click', () => { cell = size; press('cell', 'cell-' + size); render(); });
press('time', night ? 'time-night' : 'time-day');
render();
</script>
</body>
</html>
`;
}
