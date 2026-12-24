# Task Checklist — PALIMPSEST Vertical Slice 0

Tracks [implementation_plan.md](implementation_plan.md). Design: [GAME_DESIGN.md](GAME_DESIGN.md).
Previous checklist (simulation core, complete): [docs/archive/task.core-v1.md](docs/archive/task.core-v1.md)

## Phase 0 — Design and approval
- [x] Game design document (`GAME_DESIGN.md`)
- [x] Implementation plan
- [x] Plan approved: replace old spell language and retire after parity; `web/` imports `../src`; checkpoint after M2

## M1 — Grammar and resolution engine ✅
- [x] Glyph catalog: 12 Sources, 10 Forms, 9 Behaviors, 6 Triggers, 12 Inflections, conditions (`src/grammar/catalog.ts`)
- [x] Incantation model, validation, compatibility, trigger requirements (`src/grammar/validate.ts`)
- [x] Additive pricing with cost rows; the ten design spells price exactly as documented (golden tests)
- [x] Description generator, name generator, lint
- [x] Statuses v2; two-layer terrain; reaction table for Common Sources (`src/tactics/`)
- [x] Six-step resolver, Resolution Queue, Causes, Five Seals, condition snapshots (`src/resolution/engine.ts`)
- [x] Flux, Composure, Paradox, repetition strain (`src/resolution/cast.ts`) — Steady deferred to M3 with the action bar
- [x] Slice Forms, Behaviors, Triggers simulated
- [x] `previewCast` with certainty tiers; editor model; Testing Arena API (`src/api/`)
- [x] Superseded v1 files listed below — **deletion awaits approval at the M2 checkpoint**

### Design fixes made during M1 (all reflected in GAME_DESIGN.md)
- On Death aims at the killer, unless the killer is the caster (it would otherwise turn your own spell on you)
- On Death is legal on a Summon (fires when the construct is destroyed) — Thornlight Familiar needed it
- Shields absorb a flat 8; Source potency no longer thickens them
- Displacement resolves farthest-first, so a wave moves a packed line together instead of piling it up
- A wall rising under a unit is a fixed 1-tile nudge that neither spends nor benefits from Staggered/Lifted
- Rime Shard's description corrected to match what Split + Pierce actually do

### Engine bugs caught by tests during M1
- Half cover was judged from the projectile's previous tile, so it never applied — now judged from the launch point
- A zone created by a delayed clause during the Omen also ticked in that same Omen
- A trap's After Delay echo fired when the trap was hidden, not when it was sprung

### v1 files superseded (to retire after approval)
`src/spells/*`, `src/execution/*`, `src/surfaces/*`, `src/status/*`, `src/sim/*`, `src/combat/*`, `src/ai/*` (to be rebuilt on v2 in M3), `src/entities/*`, `src/content/*`, `src/demo/*`, `src/run/*` (to be rebuilt in M4), `src/grid/grid.ts`, `src/grid/los.ts`, `src/grid/cover.ts`, `src/grid/path.ts`, `src/grid/gridNode.ts`, `src/grid/topology.ts`, and their tests `tests/*.test.ts` + `tests/helpers.ts`.
Kept: `src/core/*`, `src/grid/coords.ts`.

## M2 — Scriptorium and Testing Arena ⏸ checkpoint
- [x] `web/` Next.js scaffold importing the engine from `../src` — static export builds, including Next's type check over the engine
- [x] Satchel (families, "fits the selected slot" filter, sealed glyphs marked), Incantation rows, Folio (name, sigil, generated description, costs, instability meter, Paradox, cost rows, problems and lint)
- [x] Drag-and-drop with a live drop preview (cost diff, Paradox change, refusal reason); linked clauses add, nest, reorder, remove; conditions and delays; templates in a native `<dialog>`; undo/redo (buttons and Ctrl+Z / Ctrl+Shift+Z)
- [x] Keyboard-complete: press a glyph, press a slot; Escape puts it back; every action announced in one polite live region
- [x] Testing Arena: three presets, SVG board with terrain, traps, zones and unit status; preview on hover or arrow keys with Certain / Conditional / Paradox styling; Enter or click casts; step-through of every clause's six steps; next round
- [x] Component tests (16), including building Rime Shard of Splinters with the keyboard alone
- [x] Verified in a real browser: pointer drag-and-drop, Rime Shard cast against the frozen target, desktop and 375px layouts, no console errors
- [x] **Checkpoint review** — approved to continue to M3; retiring the v1 engine deferred by Scott

### Bugs caught in the browser during M2
- dnd-kit generated different ARIA ids on server and client (hydration error) — fixed with a stable context id; its default screen-reader instructions described a keyboard flow this editor doesn't use, now replaced
- A global `button:disabled` rule sat in a CSS Module, which the production build rejects (tests don't)
- After any cast, the arena preview reported "on cooldown" because it read the board before the arena's refill — previews now use the same refilled state as casts (regression test added)
- Step-through filed a consumed status under the previous clause's Echo — clauses now open their own frame

## M3 — Tactical combat
- [x] Engine: enemy abilities are ordinary incantations; basic Strike, Steady, Interact actions; fixtures (lever, brazier) (`src/encounter/actions.ts`)
- [x] Engine: intents — tile strike, lock-on, channel, move — planned before your turn, numbered, executed after it
- [x] Engine: interrupts reconciled after every action (defeated, Frozen, Shocked, Rooted, Lifted, displaced) and redirected tile attacks re-forecast from the new position (`src/encounter/loop.ts`)
- [x] Engine: utility AI that forecasts with the real resolver; Mindless and Cunning tiers; planners claim tiles and setups so two enemies don't queue the same one (`src/encounter/ai.ts`)
- [x] Engine: Drowned Archive roster — Inkling, Tide Acolyte, Archivist Sentinel (warded front), Bound Tome (Redact) (`src/encounter/content.ts`)
- [x] Engine: encounter loop (Omen → plan → your turn → enemy turn) and Rout objective; client API in `src/api/encounter.ts`
- [x] Encounter 1 *The Reading Room Floods*; each of its four design solutions covered by a scripted test from the real opening (`tests/v2/encounter.test.ts`)
- [x] Web: battle view — shared SVG board (`web/features/board/`), intent overlay, action bar with live Paradox odds and unavailable reasons, stride/cast/strike/interact modes with previews and a preview of how a cast changes enemy intents, unit inspector, combat log, outcome dialog, keyboard control; the Scriptorium stays mounted while you fight
- [x] Web: component tests (8 battle and app tests, 24 web tests in total); production build; verified in a real browser — keyboard cast and stride, enemy turn, defeat dialog, 375px layout with no overflow, no console errors on a fresh load

### Design changes made during M3 (all reflected in GAME_DESIGN.md)
- The Sentinel's Redaction Ray is a tile-targeted strike (Beam of Stone, Potent, 9) rather than a channel, so the redirection solution works; Redact moved to the Bound Tome as a channel
- Channels begin on the author's turn and land on its next, instead of in the Omen; enemies plan after the Omen
- A displaced enemy drops the movement part of its intent and acts from where it landed
- Tuning from simulated play: Arc is a Lightning cone (short range), Flood has Far, Inklings strike for 2, the Sentinel has 3 AP
- Redaction counts down after each of your turns, so it blocks two of them; killing the redactor lifts it
- Status durations tick at the end of the victim's own turn in encounters (they ticked at round end, so anything an enemy applied expired before you acted — Shocked never stopped a Stride)

### Engine bugs caught during M3
- One Lightning clause touching several tiles of the same puddle network shocked every body in it once per tile — each body is now shocked once per clause
- Found in the browser: enemy-applied statuses expired before the player's turn (see above)
- A CSS Modules `kbd` selector broke the dev build; the dev server needed a restart to recover its cache

## M4 — Expedition shell
- [x] Engine: glyph inventory (a glyph sits in one spell at a time; rewrite and Margin Note rules) (`src/expedition/inventory.ts`)
- [x] Engine: seeded 7-layer Folio map with the design's path rules and a validator (`map.ts`)
- [x] Engine: objectives Rout / Survive / Protect, generalising `checkOutcome` (`EncounterState.goal`)
- [x] Engine: six chamber templates with sockets, squad threat budgets, the chamber validator (`chambers.ts`, `encounters.ts`)
- [x] Engine: rewards (glyph drops, Ink, Satchel limit, dismantling), Discovery events, Scriptorium rest and rewrite
- [x] Engine: profile with Codex (reactions, enemies, glyphs) and Insight; two Disciplines (Hearthwright, Tidebinder at 10 Insight)
- [x] Engine: the Drowned Lexicon Warden (family Redaction, the rising tide) (`encounter/tide.ts`, the Drowned Nave)
- [x] Engine: Post-Mortem killing chain; expedition session; save/restore with schema version; `src/api/expedition.ts`
- [x] Engine tests, including a seeded headless full run from entry to Warden (`tests/v2/expedition.test.ts`, greedy player in `tests/v2/bot.ts`)
- [x] Web: title screen, Folio map, node screens, loot and Margin Note, Scriptorium node, Codex, Post-Mortem, autosave (`web/features/expedition/`, `web/lib/storage.ts`); the editor gained an owned-glyphs mode; the battle view is driven through an `act` callback so practice and expedition share it
- [x] Web: component tests (35 web tests); production build; verified in a real browser — begin, map, a Protect fight to defeat and its Post-Mortem, reload mid-fight and Continue, loot, a Margin Note, the Codex unlock, 375px layout, no console errors
- [x] ⏸ Checkpoint review

### Found while building M4
- A Bound Tome kept re-channelling Redact while its redaction was already in force, so a lone Tome never attacked; a glyph already struck out is no longer worth channelling
- The Warden's chamber could roll all its cover sockets empty; the chamber validator refused it loudly and its cover is now fixed
- Balance probe (greedy test player, 30 seeded runs, Hearthwright), after the projectile fix below: 8 wins; deaths spread across Tide Acolyte Arc 8, Drowned Lexicon 6, Archivist Sentinel 6, flames 1, a lost Reliquary 1
- **Projectiles flew along the line-of-sight line**, which counts both tiles beside an exact diagonal, so a bolt fired corner to corner hit whoever stood beside its path (found in the browser when a bolt hit the Reliquary). Projectiles now fly a proper step-by-step path; line of sight is unchanged
- Starting-kit glyphs earned Insight as if discovered (+9 on turn zero); they are now known without paying
- A Protect ward never took a turn, so its statuses never ran out and Burning never hurt it; constructs now share your turn
- The end-of-run heading said "The Apostate falls" when the Reliquary was what fell
- Node 26's own `localStorage` global hides jsdom's in tests; the test setup supplies an in-memory one

### After the checkpoint
- [x] Regional Law, per spell (Scott's call): Conductive Stacks makes a spell using Water 1 mana cheaper and one using Fire 1 dearer, once each per spell, as its own cost row; all Archive fights, not the Testing Arena (`src/grammar/law.ts`)
- [x] `.gitignore` for `node_modules/`, `web/.next/`, `web/out/`, `.env*`; root `npm run dev` starts the web app
- [x] ⏸ Checkpoint review — approved; M5 next

## M5 — Onboarding and playtest readiness ⏸ checkpoint
- [x] Engine: Apprentice mode — the first run reveals the grammar a piece at a time (§8.4): Source and Form, then Behaviors, then Inflections with cost rows and lint, then linked clauses and the Testing Arena, then conditions; a glyph you find reveals its family; **Show full grammar** in the profile; later runs start with everything shown
- [x] Engine: three scripted opening fights for the first run, each teaching one lesson, with fixed drops; the tutorial kit and an opening Margin Note
- [x] Engine: failure-driven hints read from what the events show; a glossary of statuses and terrain for in-context help
- [x] Web: the editor hides what is not yet revealed; the Show full grammar toggle; lessons and hints in the battle view; keywords in descriptions open their definitions (`web/features/help/`); a notice when something new is revealed; the cast preview lists ground changes
- [x] Web: local playtest telemetry for the five §9.1 measures — the two questions asked in play, turn timing, authored spells, spells in winning runs — summarised against targets and exportable as JSON from the Codex; never networked
- [x] Web: accessibility pass — every terrain and Source readable without colour (patterns on the board), the board describes the tile under the cursor, focus moves to each new screen's heading, a keyboard-only walk through the tutorial's opening (see below)
- [x] Tests (464 engine, 48 web); schema version 2 for the new saved fields; browser verification — outdated saves refused and discarded, the tutorial walked by keyboard alone from the title into the first fight's fourth round (the swap, the firebreak holding, the playtest question), 375px, no console errors
- [ ] ⏸ Checkpoint review

### Found while building M5
- The root `node_modules` held only the Linux rollup binary again (an install from another platform); `npm install` restored the Windows one. `package-lock.json` shows as changed but only by line endings
- "Behind the Stacks" as first written could not be solved: a bolt's whole flight, bounces included, is 6 tiles and the Tome stood 7 away. A brute-force search over layouts found one where no straight throw from the start reaches it and a Bounce bolt does; the lesson now says exactly that
- The cast preview said "Hits no one" for a spell whose whole point was the ground; it now lists terrain changes
- The tutorial's swapped bolt kept the name "Ember Bolt"; tutorial spells now use generated names, so it becomes "Brine Spout"
- A hidden browser pane pauses animation frames, which the live region waits on, so it looked empty during automated checks; in a visible window it announces normally, and component tests cover the announcements

## M6 — Canvas renderer, animation and UI
- [x] Renderer: a board scene built from state and overlays (pure), drawn onto a canvas in layers — vellum ground, terrain patterns, structures, highlights, units, intents, cursor, effects; procedural textures; theme read from the design tokens; device-pixel-ratio aware; repaints only on change
- [x] DOM mirror: the focusable `application` element keeps its label, keys and announcements; a transparent grid of tile cells over the canvas carries hover, click and each tile's highlight, so pointer input and the existing tests need no canvas maths
- [x] Battle and Arena draw intents, fixtures, stride paths and forecasts through the scene instead of SVG children
- [x] Animation: a pure scheduler turning one action's events into a timeline of beats (cast, travel, impact, status, terrain, move, death); a player that interpolates on the canvas; skip and fast-forward; the next board key, click or shortcut finishes the animation first; reduced motion shows the same marks without movement
- [x] Tactical View: flat icons, numbers and intent arrows, no animation — a toggle (button and V), not "hold Tab", which keyboard users need for focus
- [x] Sigils (§5.3): outer ring by Form, inner pattern by Source, a notch per Behavior, a satellite rune per linked clause — on the grimoire, the Folio, the map's grimoire list and the battle's spell buttons
- [x] App shell and layout pass: one header and page frame for every screen, one panel style, the battle side panel as a single hierarchy, typography on the design scale
- [x] Tests: renderer draw calls through a recording 2D context, scene building, the animation scheduler; existing tests unchanged; browser verification at desktop and 375px in light and dark — 66 new web tests (scene, timeline, renderer, Board, playback hook, sigils, battle view controls) and 1 engine test; the 48 existing web tests pass unchanged. Browser: board, Tactical View, sigils and the new frame checked at desktop and 375px in light and dark; the board driven by keyboard alone. Animation motion was checked by instrumenting the canvas, because the preview pane throttles requestAnimationFrame to 1 fps when it is not on screen
- [ ] ⏸ Review

## M7 — A longer Folio, a livelier board
- [x] Plan approved
- [x] Board depth and light: walls with a lit top edge, a shadowed face and a shadow on the floor below; warm light pools on fire and lit braziers; a shimmer on standing water; a vignette; a gilt double-rule frame with corner pieces
- [x] Sprites with life: a cast shadow under every unit, an idle breathing bob, a white hit flash, the fallen sinking into a blot of ink, pip health bars (amber below half, red below a quarter); the ambient clock runs at 15 fps in the painted view only, never in Tactical View or under reduced motion, and pauses with the tab
- [x] Engine: an 11-layer Folio, 3–5 wide, with extra non-crossing links; a repair pass that keeps every path's rules (Scriptorium within 4, one Merchant at most, no Elites back to back); threat `6 + 2 × layer`; schema 3
- [x] Engine and web: Merchant (two common glyphs, one rare, a draught; sell loose glyphs) and Sealed Cache (choose one of three)
- [x] Map screen: roundels coloured by kind, inked roads (dotted ahead, solid behind, marching toward your choices), layer marks, a legend, a detail panel for the hovered or focused node, scrolled to your position
- [x] Impact feedback: the hit flash, and a board shake for a hit of 8 or more (the cursor stays put); rising damage numbers were already there from M6
- [x] Source trails on spells in flight: embers, flakes, sparks, chips, droplets, dots
- [x] Turn banners: "The Archive moves", then "Round N · Your turn" once the enemy turn has played; none in Tactical View or under reduced motion
- [x] Style bounty Ink on the loot screen: +3 per extra kill in one cast, +2 per terrain reaction on your turn (up to 10), +5 for a fight won without losing HP
- [x] Scouting: the foes waiting at each fight you could walk to next, in the node's label and the detail panel
- [x] Tests (481 engine, 128 web), typechecks, production build, browser check in dark and light
- [ ] ⏸ Review

### Found or decided while building M7
- **A Folio can fork less than hoped.** Links that never cross can number at most the two layers' widths less one, so a little under half the nodes can offer a second way on (45% measured over 150 seeds; average 1.66 ways on). The test asserts that bound rather than "most nodes"
- **Scriptorium spacing is 4, not §4.1's 3**, and the Scriptorium weight dropped from 12 to 4 because the repair pass adds every one the spacing rule needs; at 3, a third of every route was a Scriptorium
- CSS Modules refuses a bare `[data-kind]` selector; caught by the dev server, not by tests or the typecheck
- In the dark theme the theme's ink is pale, so shadows drawn in it came out as light bands; shade and light on the board are now fixed colours
- Not built from the plan: enemies turning to face you (most sprites are mirror-symmetric, so a flip shows almost nothing) and a recoil on hit
- `pxl`, which builds the sprite PNGs, is not on this machine; `art/board.px.js` and the PNGs are untouched
- Prettier reflowed some untouched lines in `Battle.tsx` while I added the banners
- Saved runs from before schema 3 are refused and discarded, as designed

## Sprite takes — five sets for review
- [x] A sprite sculptor in `web/art/styles` (TypeScript, no new dependencies): parts as distance fields, lit as raised surfaces, then banded, dithered, outlined, painted or inked per style; its own PNG writer
- [x] Five takes, each redrawing the 8 units, braziers, levers, floors (with dark-theme versions), raised boards, walls, crates, shelves, flames and puddles: Cute (24 px), Gothic (32 px), 16-bit (32 px), Realistic (64 px, smoothed), Illuminated woodcut (48 px, smoothed)
- [x] `npm run art:styles` writes `web/public/art/styles/<set>/*.png` and the review page `/art/styles/index.html` (each set in a sample room, its cast and its tiles, beside the current sprites; light or dark floors; three square sizes)
- [x] `?sprites=<set>` on the game swaps a set in; anything a set doesn't draw (ice, oil, ink, chasm…) stays the current sprite; painted sets draw smoothed
- [x] Tests (26 new web tests: PNG writer, colour ramps, shapes and rendering, the set switch, the page; 481 engine, 154 web), typechecks, browser check of the page in both themes and of gothic and realistic on a real board
- [x] Review: the illuminated woodcut chosen

## The woodcut becomes the game's art
- [x] The eight sprites no take drew yet, in every take: ice (crosshatch), charged ground (zigzag), rubble (blocks), oil (sheen), ink (dots), grate (grid), curtain (bars), chasm; each keeps its legend motif so the board still reads without colour
- [x] Woodcut parts can be left uninked (`ink: false`) for washes and sheens that would otherwise vanish into a black line
- [x] The board draws the woodcut set by default, smoothed; `?sprites=original` brings back the first pixel art (`art/board.px.js`), and the other takes stay selectable
- [x] Review page: the original pixel art as the baseline, the woodcut row opens the game, the sample room and tile strip show every terrain
- [x] Tests, typechecks, browser check of the default board
- [x] The other four takes and the original pixel art stay, as candidate theme options
- [ ] ⏸ Review

## Vite instead of Next.js, and a working GitHub Pages deploy
- Why the first eleven tries failed: the workflow installed and uploaded from the repository root while the app is in `web/`, later triggered on `main` when the branch is `master`, and `basePath` did not reach the sprite addresses
- [x] Merged the GitHub-side commits into local `master`
- [x] `web/index.html`, `web/app/main.tsx` and `web/vite.config.mts` replace the Next.js config, layout and page; dev stays on port 3100, and the build typechecks first and writes `web/dist`
- [x] Sprite addresses relative, in the game and on the review page
- [x] `.github/workflows/deploy.yml`: typecheck, engine and web tests, build, publish
- [x] The workflow's steps rehearsed on Linux with Node 24 from a clean copy; the build played from `/spellclaude/`
- [ ] ⏸ Push, and check the live site
