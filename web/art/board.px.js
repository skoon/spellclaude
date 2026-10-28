// Board sprites for the canvas renderer (features/board/render.ts).
// Build with the pxl skill, from web/:
//   node <pxl>/bin/pxl.js build art/board.px.js --out public/art --no-preview
// Tiles are 16x16 with no outline; units and fixtures are 14x14 plus a 1px outline.

pal({
  k: "#1b1a24", h: "#110f18", w: "#f6f1e4",
  // flagstones, light and dark theme
  q: "#f0ead9", f: "#e2dac6", F: "#cdc3aa", m: "#a99e85",
  v: "#3a414e", V: "#2f3540", x: "#262b34", X: "#1a1e25",
  // wood
  o: "#b07d4c", O: "#8a5a34", n: "#5e3b22",
  // stone
  s: "#8d877c", S: "#6c675e", d: "#4a463f", D: "#2f2c28",
  // book spines, cloth, gold
  r: "#b8392f", R: "#6e1f1b", b: "#2c4e9e", B: "#1d3570", c: "#5d82d0",
  g: "#3f7d47", G: "#1f4a27", y: "#d9ab3a", Y: "#9a7419", p: "#ece2c6", P: "#c7b994",
  // iron, tide, ink, flame
  a: "#9aa2b0", A: "#6b7383", z: "#444b58",
  t: "#2f8a8a", T: "#1d5e60", u: "#86d0c8",
  i: "#4a4278", I: "#6d64a6", j: "#2c2650",
  e: "#ffd866", E: "#f08a2c",
  // terrain: water, ice, lightning, oil
  W: "#2b5fa8e8", M: "#1f467f", H: "#9cc4ee",
  C: "#e0f1f7", K: "#b3d8e6", J: "#6fa6c0",
  L: "#7d5fe0", Q: "#ece4ff", N: "#6b4fc860",
  Z: "#231d1ae8", l: "#8a6a3a",
})
ramps("kzAa", "DdSs", "nOo", "mFfq", "XxVv", "kRr", "kBbc", "kGg", "kYy", "kTtu", "kjiI")

// ------------------------------------------------------------------ tiles

// Flagstones: one bevelled stone per tile, so the grid reads; a few are chipped or cracked.
const flagstone = (...marks) => (c) => {
  c.rect(0, 0, 16, 16, "f")
  c.hline(0, 0, 16, "q"), c.vline(0, 0, 16, "q")
  c.hline(1, 14, 15, "F"), c.vline(14, 1, 14, "F")
  c.hline(0, 15, 16, "m"), c.vline(15, 0, 16, "m")
  for (const mark of marks) mark(c)
}
sprite("floor_1", { w: 16, h: 16 }, flagstone())
sprite("floor_2", { w: 16, h: 16 }, flagstone((c) => (c.rect(12, 12, 3, 3, "m"), c.px(12, 12, "F"), c.px(11, 14, "m"))))
sprite("floor_3", { w: 16, h: 16 }, flagstone((c) => (c.line(1, 6, 4, 9, "F"), c.px(5, 9, "F"), c.px(6, 10, "F"))))
const NIGHT = { q: "v", f: "V", F: "x", m: "X" }
for (let i = 1; i <= 3; i++) sprite(`floor_${i}_dark`, { base: `floor_${i}`, swap: NIGHT })

// Raised floor: the balcony's boards.
sprite("floor_high", { w: 16, h: 16 }, (c) => {
  c.rect(0, 0, 16, 16, "o")
  for (const [y, seam] of [[0, 11], [4, 3], [8, 13], [12, 6]]) {
    c.hline(0, y + 3, 16, "n")
    c.hline(0, y, 16, "O")
    c.vline(seam, y, 3, "n")
    c.px(seam + 2, y + 1, "n")
  }
})
sprite("floor_high_dark", { base: "floor_high", swap: { o: "O", O: "n", n: "D" } })

// Dressed stone in offset courses.
sprite("wall", { w: 16, h: 16 }, (c) => {
  c.rect(0, 0, 16, 16, "S")
  for (let row = 0; row < 4; row++) {
    const y = row * 4
    c.hline(0, y, 16, "s")
    c.hline(0, y + 3, 16, "D")
    for (let x = row % 2 ? 4 : 0; x < 16; x += 8) c.vline(x, y, 3, "D")
  }
  c.px(6, 5, "d"), c.px(13, 10, "d"), c.px(2, 13, "d")
})
sprite("wall_dark", { base: "wall", swap: { s: "S", S: "d", d: "D", D: "h" } })

// A bookcase: three shelves of spines.
sprite("shelf", { w: 16, h: 16 }, (c) => {
  c.rect(0, 0, 16, 16, "n")
  c.rect(1, 1, 14, 14, "D")
  const spines = ["r", "b", "p", "g", "y", "R", "c", "G", "P", "B"]
  let k = 0
  for (const y of [1, 6, 11]) {
    for (let x = 1; x < 15; x += 2) {
      const top = y + ((x * 7 + y) % 3 === 0 ? 1 : 0)
      c.rect(x, top, x === 13 ? 2 : 2, y + 4 - top, spines[k++ % spines.length])
      c.vline(x + 1, top, y + 4 - top, ".")
    }
    c.hline(0, y + 4, 16, "O")
  }
  shade([9, 1, 6, 14])
})

// Shipping crate: a frame and a diagonal brace.
sprite("crate", { w: 16, h: 16 },
  rect(1, 1, 14, 14, "o"),
  hline(1, 5, 14, "O"), hline(1, 10, 14, "O"),
  line(2, 13, 13, 2, "O", 2),
  box(1, 1, 14, 14, "n"), box(2, 2, 12, 12, "O"),
  px(3, 3, "y"), px(12, 3, "y"), px(3, 12, "y"), px(12, 12, "y"))

// Ground terrain, drawn over the floor. Each keeps its legend motif (motifs.ts), so the board
// still reads without colour: ripples, crosshatch, triangles, zigzags, blocks, sheen, dots, grid, bars.
sprite("puddle", { w: 16, h: 16 },
  rect(0, 0, 16, 16, "W"), ring(5, 5, 3, "H"), ring(12, 11, 2, "H"), hline(2, 13, 3, "M"), hline(10, 3, 3, "M"))
sprite("ice", { w: 16, h: 16 }, (c) => {
  c.rect(0, 0, 16, 16, "K")
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) if ((x - y + 16) % 8 === 0 || (x + y) % 8 === 7) c.px(x, y, "J")
  c.rect(2, 2, 3, 2, "C"), c.rect(10, 9, 3, 2, "C"), c.px(13, 3, "C")
})
sprite("flames", { w: 16, h: 16 },
  rect(0, 12, 16, 4, "R"),
  poly([0, 15, 4, 3, 8, 15], "E"), poly([2, 15, 4, 8, 6, 15], "e"),
  poly([7, 15, 12, 5, 16, 15], "E"), poly([10, 15, 12, 10, 14, 15], "e"),
  hline(0, 15, 16, "r"), px(4, 13, "w"), px(12, 13, "w"))
sprite("charged", { w: 16, h: 16 },
  rect(0, 0, 16, 16, "N"),
  line(0, 9, 3, 5, "L", 2), line(3, 5, 7, 10, "L", 2), line(7, 10, 11, 5, "L", 2), line(11, 5, 15, 9, "L", 2),
  line(0, 9, 3, 5, "Q"), line(3, 5, 7, 10, "Q"), line(7, 10, 11, 5, "Q"), line(11, 5, 15, 9, "Q"))
sprite("_chunk", "sss\nsSd")
sprite("_block", "ssss\nsSSS\nsSSd\nSddd")
sprite("rubble", { w: 14, h: 14, outline: "d" },
  stamp("_block", 0, 1), stamp("_chunk", 7, 0), stamp("_block", 9, 7), stamp("_chunk", 2, 9), stamp("_chunk", 6, 11), px(12, 2, "S"))
sprite("oil", { w: 16, h: 16 }, (c) => {
  c.rect(0, 0, 16, 16, "Z")
  for (let x = 0; x < 16; x++) {
    const y = Math.round(Math.sin((x / 16) * Math.PI * 2) * 2)
    c.px(x, 5 - y, "l"), c.px(x, 12 - y, "I")
  }
})
sprite("ink", { w: 16, h: 16 }, (c) => {
  c.rect(0, 0, 16, 16, "j")
  for (let y = 1; y < 16; y += 5) for (let x = (y % 2 ? 1 : 3); x < 16; x += 5) c.rect(x, y, 2, 2, "I")
})
sprite("grate", { w: 16, h: 16 }, (c) => {
  c.rect(0, 0, 16, 16, "X")
  for (const at of [3, 11]) c.rect(at, 0, 2, 16, "A"), c.rect(0, at, 16, 2, "A"), c.vline(at, 0, 16, "a"), c.hline(0, at, 16, "a")
})
sprite("curtain", { w: 16, h: 16 }, (c) => {
  c.rect(0, 0, 16, 16, "#b8392f40")
  for (let x = 2; x < 16; x += 6) c.rect(x, 0, 2, 16, "#b8392fc8"), c.vline(x, 0, 16, "#e2837ac8")
})

// A drop: the lip of the floor, then dark.
sprite("chasm", { w: 16, h: 16 }, rect(0, 0, 16, 16, "h"), hline(0, 0, 16, "D"))

// Fixtures, drawn over a floor tile.
sprite("_lever_base", { w: 14, h: 14 },
  rect(3, 10, 8, 3, "A"), hline(3, 10, 8, "a"), hline(3, 12, 8, "z"), px(4, 11, "z"), px(9, 11, "z"))
sprite("lever", { w: 14, h: 14, outline: "k" },
  stamp("_lever_base", 0, 0), line(7, 10, 3, 2, "n", 2), rect(2, 1, 3, 3, "r"), px(2, 1, "w"))
sprite("lever_used", { w: 14, h: 14, outline: "k" },
  stamp("_lever_base", 0, 0), line(6, 10, 10, 2, "n", 2), rect(9, 1, 3, 3, "R"))

sprite("_brazier", { w: 14, h: 14 },
  line(4, 9, 2, 13, "z"), line(9, 9, 11, 13, "z"), vline(7, 9, 5, "z"),
  rect(2, 6, 10, 3, "A"), hline(2, 6, 10, "a"), hline(3, 9, 8, "z"))
sprite("brazier", { w: 14, h: 14, outline: "k" },
  stamp("_brazier", 0, 0),
  `
  .....E........
  ....EE..E.....
  ...EeE.EE.....
  ...EeeEeE.E...
  ..EeewweeEE...
  ..EewwwweEE...`,
  glow("eE", { r: 2, strength: 0.4 }))
sprite("brazier_used", { w: 14, h: 14, outline: "k" },
  stamp("_brazier", 0, 0), hline(3, 5, 8, "d"), px(5, 5, "R"), px(8, 5, "E"), px(6, 4, "d"))

// ------------------------------------------------------------------- units

// The player: a hooded scribe in lapis, eyes lit under the cowl, staff in hand.
sprite("_apostate", { mx: true }, `
  ......b
  .....bc
  ....bcb
  ....bhh
  ...bheh
  ...bhhh
  ..bbbhh
  ..bcbbB
  .bcbbBy
  .bcbbBB
  .bcbBBb
  bccbBBb
  bcbbBBb
  BBBBBBB`)
sprite("apostate", { base: "_apostate", outline: "k" },
  shade([10, 7, 3, 6]), vline(13, 2, 12, "O"), px(13, 1, "e"), px(13, 0, "y"))

// A blot of living ink with drips.
sprite("inkling", { mx: true, outline: "k" }, `
  .......
  .......
  ....iii
  ..iiIIi
  .iiIIii
  .iIiiii
  iiiwwii
  iiiwkii
  iiiiiii
  .iiiiii
  .jiiiij
  ..i.ij.
  ..i..j.
  ..j....`)

// Sea-green robes, a pale mask, a hem of waves; a staff crowned with a pearl.
sprite("_acolyte", { mx: true }, `
  ......t
  .....tt
  ....ttu
  ....tww
  ...ttkw
  ...ttww
  ..tTttt
  ..tTTtt
  .tTTtty
  .tTTttt
  .tTTttt
  tTTtttt
  uTuTutu
  TuTuTuT`)
sprite("tide_acolyte", { base: "_acolyte", outline: "k" }, vline(0, 2, 12, "n"), px(0, 1, "w"), px(0, 0, "u"))

// A helm with a burning visor over a tower shield.
sprite("archivist_sentinel", { mx: true, outline: "k" }, `
  ....aaa
  ...aaaa
  ...aAAA
  ...arrr
  ...aAAA
  .zzzzzz
  .zaRRRR
  .zaRRRy
  .zaRRyy
  .zaRRRy
  .zaRRRR
  ..zaRRR
  ...zaRR
  ....zzz`)

// A closed book bound with a strap, watching.
sprite("bound_tome", { w: 14, h: 14, outline: "k" },
  rect(1, 2, 11, 11, "r"),
  rect(12, 3, 2, 9, "p"), hline(12, 5, 2, "P"), hline(12, 8, 2, "P"),
  box(1, 2, 11, 11, "R"),
  px(2, 3, "y"), px(10, 3, "y"), px(2, 11, "y"), px(10, 11, "y"),
  rect(8, 6, 6, 3, "n"), rect(11, 6, 2, 3, "y"),
  `
  ..............
  ..............
  ..............
  ..............
  ..............
  ...www........
  ..wrkrw.......
  ...www........`)

// The Warden: an open, waterlogged book with an eye in its spine.
sprite("drowned_lexicon", { mx: true, outline: "k" }, `
  .......
  .......
  .ppp...
  pPppp..
  pppPppp
  pPppwwr
  ppPpwrk
  pPppwwr
  ppPpppp
  TTTTTTT
  TttttTT
  .TTTTTT
  ..u..g.
  ..u....`)

// The ward: a gilt casket on a lectern, its relic glowing.
sprite("reliquary", { mx: true, outline: "k" }, `
  .......
  .....ee
  ....eww
  .....ee
  .yyyyyy
  .yYbbbb
  .yYbbcb
  .yYbbbb
  .YYYYYY
  ...oOOO
  ....oOn
  ....oOO
  ..ooOOO
  .nnnnnn`, glow("e", { r: 2, strength: 0.4 }))

// The Testing Arena's straw target.
sprite("dummy", { mx: true, outline: "k" }, `
  .......
  ....yyy
  ...yYyy
  ...yyyy
  ....YYn
  yyyyyyy
  YyyyyyY
  ...yrrr
  ...yrww
  ...yrrr
  ...yyyy
  ......n
  ......n
  ....nnn`)

