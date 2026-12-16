# Implementation Plan — PALIMPSEST Vertical Slice 0

**Status:** M1-M3 complete. M4-M6 below - **awaiting your review**.
**Design source:** [GAME_DESIGN.md](GAME_DESIGN.md) — §9.1 defines the slice scope; this plan is how it gets built.
**Previous plan (simulation core, complete):** [docs/archive/implementation_plan.core-v1.md](docs/archive/implementation_plan.core-v1.md)

---

## 0. Decisions (defaults chosen — the three marked ❓ need your call)

| Decision | Choice | Rationale |
|---|---|---|
| Engine | Evolve the existing TypeScript core | Determinism, event log, seeded RNG, grid/LoS/pathing, utility AI and node map all carry over. What changes is the spell language, resolution model, terrain, statuses and economy. |
| ❓ Old spell language | **Replace in place**; retire superseded modules once the new ones reach parity | See §2. Retiring means deleting files, so the deletion step is gated on your explicit approval at the end of M1. |
| Client framework | **Next.js (App Router, static export) + React**, TypeScript strict | Your frontend standard. Pure client-side game, so `output: 'export'`, no server. |
| Styling | CSS Modules + custom properties, Flexbox/Grid | Your standard; no Tailwind. |
| Board rendering | **SVG in React**, not canvas | 10×10 boards are tiny; SVG is crisp, inspectable, accessible, and testable with Testing Library. Canvas buys nothing at this scale. |
| Drag-and-drop | **`@dnd-kit/core`** | Keyboard sensor and screen-reader announcements built in — the design requires a keyboard path for every drag. Hand-rolling accessible DnD is weeks of work. |
| Component tests | Vitest + React Testing Library + jsdom | Same runner as the engine. |
| ❓ Repo layout | **`web/` Next.js app importing the engine from `../src`** | No file moves. `experimental.externalDir` + a `@engine/*` path alias. Workspaces are cleaner long-term, but moving `src/` and `tests/` is churn you didn't ask for. |
| ❓ Delivery cadence | **Checkpoint after M2** (engine + editor + arena) | The editor is the riskiest, most taste-driven part of the design. Worth your eyes before combat UI is built on top of it. |

### 0.1 Decisions for M4-M6 (your calls, 2026-09-23)

| Decision | Choice | Consequence |
|---|---|---|
| Run persistence | **Save to `localStorage` during M4** | Run state is plain cloneable data, so this is a serialize/restore layer plus a schema version. A refresh no longer costs an expedition. |
| M6 board rendering | **Full canvas renderer**, replacing the SVG board | Most headroom for animation and future art. It takes the board out of the accessibility tree, so M6 carries a DOM mirror (§M6.1) to keep keyboard control, screen readers and the existing component tests working. |
| M6 extras | **Animation + Tactical View**, **UI/layout redesign** | No audio and no touch/mobile work this milestone; both stay on the roadmap. |
| Cadence | **Checkpoints after M4 and after M5** | Two stops for your review before the art pass builds on top. |

---

## 1. Architecture

```
web/  (Next.js, client only)
  app/                     routes: / (title), /run, /scriptorium, /arena, /codex
  features/scriptorium/    satchel, incantation rows, folio preview, templates, lint
  features/arena/          sandbox board + step-through resolution
  features/combat/         board SVG, intent overlay, action bar, resolution log
  features/expedition/     folio map, node screens, post-mortem
  lib/store.ts             useSyncExternalStore wrapper around a GameSession
       |
       |  imports only the public engine API
       v
src/  (engine — pure TypeScript, no DOM)
  api/          GameSession, previewCast(), editor model — the ONLY surface web/ may import
  grammar/      glyph catalog (all 48), incantation model, validation, costs,   ← NEW
                description + name generation, lint
  resolution/   six-step resolver, Resolution Queue, Causes, Five Seals,        ← NEW
                condition snapshots, Paradox
  terrain/      two-layer ground/air tiles, reaction table                      ← NEW (replaces surfaces/)
  status/       v2 status set: binary + Chill/Rot escalators                    ← REWORKED
  combat/       rounds (Omen → you → constructs → enemies → end), Stride,       ← REWORKED
                interrupts, intents with order/tile/lock-on/channel, redirection
  ai/           utility AI on the new action set; shared forecaster             ← ADAPTED
  run/          folio map, chambers + sockets + validator, nodes, codex,        ← EXTENDED
                insight, disciplines
  content/      glyph data, statuses, Archive enemies, chambers, templates      ← REPLACED
  core/ grid/ entities/ sim/                                                    ← KEPT (small changes)
```

### 1.1 The public API boundary

`web/` never reaches into engine internals. `src/api/` exposes:

- `createSession(seed, discipline)` → `GameSession` (run state + current encounter)
- `session.dispatch(action)` → `GameEvent[]` — every player action
- `previewCast(session, spell, target)` → `CastPreview` — tile effects tagged **Certain / Conditional / Uncertain / Unrecorded**, cost panel, Paradox odds, friendly casualties
- `editor.*` — pure functions over an `Incantation`: `validate`, `price` (with cost rows), `describe`, `name`, `lint`, `diff(before, after)`
- `arena.*` — sandbox session with presets and step-through

One forecaster backs `previewCast`, the enemy AI, and enemy telegraphs, as the design requires.

### 1.2 Resolution model (the biggest engine change)

Core v1 resolved triggers recursively with a depth budget. The design requires:

- the **six steps** per clause (Strike, Afflict, Move, Shape, Settle, Echo);
- a **FIFO Resolution Queue** (own linked clauses in written order, then other units' reactions);
- **Causes** carried by every effect, and the **Five Seals** (pay once, one echo per target per Cause, once-a-round reactions, generation limit 3, tile once), plus a 64-entry hard ceiling;
- **condition snapshots** at the trigger instant.

This is a new module, `resolution/`, with its own event kinds (`step.*`, `queue.enqueued`, `queue.sealed`) so the combat log and the Arena step-through are driven straight from events.

### 1.3 What changes in kept modules

| Module | Change |
|---|---|
| `grid/cover.ts` | Multiplicative cover → flat: half cover −2, full cover blocks; high ground ignores half cover, +1 reach |
| `grid/gridNode.ts` | `surface` → `ground` + `air` layers; add conductive metal, chasm, interactables |
| `combat/actions.ts` | 1 AP per tile → **Stride** (1 AP, up to 3 tiles); add Steady, Interact |
| `entities/components.ts` | `heat` → `flux`/`composure`; add `Anchored`, construct and intent-order fields |
| `sim/events.ts` | Event union extended for resolution steps, queue, Paradox, intents, interrupts |
| `run/nodeMap.ts` | Add node kinds and path constraints (Scriptorium within 3 layers, etc.) |

---

## 2. Migration of the old spell language

| v1 module | Fate | Replaced by |
|---|---|---|
| `spells/nodes.ts`, `effects.ts`, `registries.ts`, `compiler.ts`, `validate.ts` | retire | `grammar/*` |
| `spells/predicates.ts` | adapt | `grammar/conditions.ts` |
| `execution/simulate.ts` | adapt geometry, retire the rest | `resolution/forms/*`, `resolution/behaviors/*` |
| `execution/pipeline.ts`, `triggers.ts`, `pending.ts`, `effects.ts`, `elementalHit.ts` | retire | `resolution/*` |
| `execution/damage.ts`, `movement.ts`, `knockback.ts` | adapt | same names under `resolution/` |
| `execution/surfaceSystem.ts`, `surfaces/*` | retire | `terrain/*` |
| `status/combos.ts` | retire | combos become Source laws in `content/sources.ts` |
| `content/*` (7 elements, demo spells, enemies, encounters) | retire | new `content/*` |
| `demo/*` ASCII harness | keep as `npm run demo:legacy` until M3 ships the real board, then retire | web client |
| `tests/*` for retired modules | retire with their modules | new suites per module |

**Nothing is deleted during M1.** New modules are built alongside. At the end of M1, once new tests cover the same ground, I will list the exact files to remove and wait for your approval.

---

## 3. Milestones

Each milestone ends with: `npm test` green, `npm run typecheck` clean, and — for UI milestones — the feature exercised in a real browser via the preview tools, with screenshots.

### M1 — Grammar and resolution engine (headless)

- **Glyph catalog:** all 12 Sources, 10 Forms, 9 Behaviors, 6 Triggers, 12 Inflections, conditions — as data, with a `simulated: boolean` flag for slice scope.
- **Incantation model and validation:** structural limits, Behavior×Form compatibility, Trigger requirements, reasons for every rejection, all errors at once.
- **Pricing:** additive AP / mana / instability / cooldown with per-chip cost rows; conditional halving; Gentle; link tax.
- **Description and name generators**, and **lint**.
- **Statuses v2** and **two-layer terrain** with the reaction table for the six Common Sources.
- **Resolution:** six steps, queue, Causes, Five Seals, snapshots, Paradox with disclosed odds, repetition strain, Flux/Composure/Steady.
- **Forms** Projectile, Beam, Cone, Wave, Wall, Zone, Trap. **Behaviors** Bounce, Pierce, Split, Chain, Linger, Home. **Triggers** On Impact, After Delay, On Death.
- **`previewCast`** with certainty tiers.
- **Golden tests:** all ten design-doc spells price exactly as §6 states; the five slice spells resolve as described; each Seal has a loop test that would not terminate without it.

### M2 — Scriptorium and Testing Arena (web) · ⏸ checkpoint

- Next.js app scaffold under `web/`, design tokens (Source colour + pattern language), app shell.
- **Satchel** (tabs, "fits here" filter, disabled reasons), **Incantation rows** (drag, drop, reorder, keyboard path), **Folio** (name, description, cost panel, cost rows, live diff, lint), **templates**.
- **Testing Arena:** 3 presets (Cluster, Wet line, Frozen target), step-through resolution driven by events, Flux slider, reactions recorded.
- Component tests for every editor interaction, including keyboard-only building of Rime Shard of Splinters.

### M3 — Tactical combat client

- SVG board: terrain layers with patterns, units, cover and elevation, duration rings.
- Intent overlay: numbered, tile vs lock-on, channel hourglass; redirection preview when you target the attacker.
- Action bar (Stride, Cast, Strike, Steady, Interact), cast preview in certainty styles, Paradox odds on the button.
- Resolution log grouped by the six steps; fast-forward; Tactical View (Tab).
- Engine: rounds with Omen and construct phases, interrupts table, redirection, friendly fire, collisions and ledges.
- **Archive roster:** Inkling, Tide Acolyte, Archivist Sentinel (Redaction), Bound Tome; AI adapted to Stride and move-then-cast.
- Encounter 1 (*The Reading Room Floods*) playable, with each of its four design-doc solutions verified by a scripted test.

### M4 — Expedition shell · ⏸ checkpoint

The run around the fight: one Folio of seven layers, the nodes between fights, and everything you carry from one to the next. Scope is §9.1 — the Drowned Archive only, no Merchant, no Experiment, no Capture.

**Engine — `src/expedition/`** (a new module; the v1 `src/run/` stays untouched and unreferenced)

| File | Contents |
|---|---|
| `types.ts` | `ExpeditionState`: seed, folio, map, position, grimoire, satchel, ink, HP, codex, insight, log. Plain data, `structuredClone`-able, like `BattleState`. |
| `map.ts` | Seeded 7-layer branching map: entry, five layers of choice, Warden. Node weights from §4.1. `validateMap` enforces the design's rules — edges never cross, every path meets a Scriptorium within 3 layers, at most one Merchant per path, no back-to-back Elites — and generation retries until a seed passes. |
| `chambers.ts` | Six hand-built chamber templates with terrain **sockets** filled from the Drowned Archive palette. `assembleEncounter(template, folio, layer, objective, seed)` plus the §4.4 validator: objectives reachable, cover within one Stride of your spawn, no enemy within 4 tiles, at least two interactable features. |
| `squads.ts` | Threat budget `6 + 3 × layer`, `+8` for an Elite, spent against roster costs from the M3 content module. |
| `objectives.ts` | **Rout**, **Survive** (hold N rounds) and **Protect** (a ward lives). Each is a predicate over `EncounterState` plus display text, generalising the M3 loop's `checkOutcome` rather than replacing it. |
| `rewards.ts` | Glyph drops and Ink per node (§4.1), Satchel limit 12, grimoire slots 4 (+1 from the Warden), and the **Margin Note**: one free add, remove or swap on one spell after every fight. |
| `codex.ts` | Recorded reactions, enemy dossiers, glyph entries, and **Insight** at 1 per new reaction or glyph, 2 per new enemy, 5 per Warden. Recording is driven by the event stream, so anything the player witnesses is recorded whether or not they won. |
| `postmortem.ts` | The killing chain: walks the last encounter's events back from `died` through its `cause` to the cast that began it, and returns replayable steps. |
| `warden.ts` | **The Drowned Lexicon**, the Folio boss: redacts a whole glyph family rather than one glyph, floods the room on a timer, and carries the dossier text that teaches the fight. |
| `session.ts` | Start a run, choose a node, enter and resolve an encounter, take rewards, rest and rewrite at a Scriptorium, die. One action list, so the client never mutates state itself. |
| `save.ts` | `serialize` / `restore` behind a `schemaVersion`. An unreadable or stale save is reported, never silently migrated: it offers to discard and start fresh. |

`src/api/expedition.ts` is the client surface, in the same shape as `src/api/encounter.ts` — every call takes a state and returns a new state, its events, and a rejection reason.

**Web — `web/features/expedition/`**

- **Title screen**: new expedition with a Discipline choice, continue a saved run, Codex.
- **Folio map**: seven layers as a real branching graph — what each node offers, what you can reach, where you stand.
- **Node screens**: Skirmish and Elite hand off to the M3 battle view; Discovery is a choice with consequences; Scriptorium rests you 30% and opens the existing editor for a full rewrite; Warden.
- **Between fights**: loot (glyph drops, Ink, the Satchel over-limit prompt), the Margin Note revision, grimoire slots.
- **Codex and Post-Mortem**: recorded reactions and dossiers; on death, the killing chain stepped through with the existing resolution stepper, plus the marginal note.
- **Saving**: autosave after every node and every player turn; Continue on the title screen.

**Tests.** Map constraints across hundreds of seeds; the chamber validator over every template and socket fill; squad budgets; objective predicates; reward and Insight accounting; a save round-trip and a deliberately corrupted save; and a scripted, seeded, headless full run that walks from the entry to the Warden through the API alone. Component tests for map navigation, loot, the Margin Note, the Scriptorium rest and the Post-Mortem.

### M5 — Onboarding and playtest readiness · ⏸ checkpoint

- **Apprentice mode**: the §8.4 progressive-disclosure table, expressed as which slots the editor renders. Encounter 1 shows Source and Form only; Behaviors appear with the first Bounce glyph; the first Scriptorium reveals Inflections, cost rows and lint; Encounter 3 reveals linked clauses and points at the Testing Arena; conditions and Consume open after the first Warden. **Show full grammar** turns everything on, and a second run defaults to it.
- **Scripted first three encounters** whose boards and drops teach those lessons: the fire you must put out, the enemy behind cover, the dummies worth trying a spell on first.
- **In-context help**: every keyword in a generated description links to its Codex entry, and failures generate hints from what the events actually show (*"Your Leaping Storm Lance leapt into you. Selective prevents this."*).
- **Telemetry for the five §9.1 measures**, local only and never networked: authored-spell rate, spell diversity across wins, preview accuracy, player-turn duration, and the post-death question. Exportable as JSON from the Codex.
- **Accessibility pass**: a keyboard-only run from title screen to Warden, colour-independent patterns checked against the Source table, the reduced-motion path, and a focus and live-region audit of every screen M4 added.

### M6 — Canvas renderer, animation and UI

The presentation milestone: the board becomes a canvas, the event stream drives animation, and the client gets a coherent shell.

#### M6.1 Canvas renderer with a DOM mirror

`web/features/board/` gains a canvas renderer and loses the SVG one. Rendering is a pure function of `(BattleState, overlays, theme)` onto layers drawn in order: vellum ground, terrain patterns, structures, highlights, units, intents, cursor, effects.

**The accessibility problem, and the answer.** A canvas has no accessibility tree, so the keyboard control, screen-reader labels and every board test would die with the SVG. The canvas is therefore pixels only, and beneath it sits a **DOM mirror**: the same `role="application"` container with the same `aria-label` contract, plus one focusable element per interactive tile carrying its label. The mirror is what the keyboard drives and what the tests query; the canvas is what the eye sees, painted from the same state. The existing battle and arena tests keep passing unchanged. This mirror is the price of canvas at 120 tiles, and it is worth stating plainly that it is the reason I would not otherwise reach for one.

- **Look** (§5.2): vellum ground with paper grain, woodcut unit silhouettes, per-Source colour **and** pattern, Form silhouettes, duration rings, and red intent edges weighted by damage. Textures are generated procedurally at load, so there are no art assets to produce.
- Device-pixel-ratio aware, resizes with its container, and repaints only when state changes.

#### M6.2 Animation from the event stream

- A scheduler turns one action's events into a timeline — cast, travel, impact, status, displacement, death — played in resolution order, so what you watch matches the log.
- **Fast-forward** and **skip**: the board is never a hostage to an animation.
- `prefers-reduced-motion` replaces motion with the same marks, static — already a project rule.
- **Tactical View** (a toggle, V or its button; built instead of "hold Tab", which keyboard users need for focus): flat icons, numbers and intent arrows, no animation, per §5.2.

#### M6.3 UI and layout redesign

- A real app shell: title, expedition map, battle, Scriptorium and Codex, with consistent headers, panels and focus handling.
- **Spell sigils** (§5.3) generated from the grammar — outer ring by Form, inner fill by Source, a notch per Behavior, a satellite rune per linked clause — on the grimoire page, the Folio and the loot screen.
- A typography and spacing pass over the Scriptorium and battle panels, with the log, inspector and intent list reworked into one information hierarchy.

**Tests.** The renderer draws through a recording 2D context, so draw calls are asserted in jsdom without pixels: layer order, one mark per unit, patterns by Source, intent weighting. The DOM mirror keeps the existing board tests honest. The animation scheduler is a pure function from events to a timeline and is tested as one, including the reduced-motion and skip paths. Browser verification with screenshots at desktop and 375px, in both themes.


### M7 — A longer Folio, a livelier board

Scott's brief: a UI and graphics pass on the play area and sprites, a longer path with more choices, and five changes of my own that make the game look better and play better. Time-boxed to one session.

#### M7.1 Play area and sprites (web)

- **Depth**: walls drawn as raised blocks, a lit top edge and a shadowed face where they meet the floor, with a soft shadow cast onto the flagstones; units stand on a drop-shadow ellipse instead of a flat pool.
- **Light**: warm light pools around braziers and flames, a cool shimmer on water, a vignette, and an illuminated-manuscript frame (gilt rule, corner flourishes) around the board.
- **Sprites with life**: an idle breathing bob, each enemy turned to face you, a white hit flash and a recoil during playback, death as the sprite sinking into an ink blot, and a pip health bar under every unit.
- An ambient loop drives the idle motion only in the painted view with motion allowed; Tactical View and reduced motion stay still, and the loop stops when the tab is hidden.
- **Limit**: the pixel-art PNGs are built by the `pxl` tool, which is not on this machine, so `art/board.px.js` and the PNGs are left alone. The sprite work here is in how they are drawn, not the pixels themselves.

#### M7.2 A longer Folio with more choices (engine and web)

- **11 layers** instead of 7 (entry, nine layers of choice, Warden); layers 3–5 nodes wide instead of 2–4; extra non-crossing links so most nodes offer two or three ways on.
- **Merchant** (§4.1, weight 8, at most one per path): three glyphs for sale (common 12 Ink, rare 25) and a healing draught (+8 HP, 10 Ink), each bought once. Ink finally has a use.
- **Sealed Cache** (new, weight 8): choose one of three glyphs, free. A pick rather than a random drop.
- Threat grows more gently over the longer road: `6 + 2 × layer` (layer 9 buys 24, the old layer 5 bought 21).
- Save schema 3: a run saved before this is refused and discarded, as with every earlier shape change.
- **Map screen**: drawn node roundels per kind, the route taken inked in, open nodes pulsing, a legend, and the current page scrolled into view.

#### M7.3 Five changes of my own

1. **Impact feedback**: damage and healing numbers rise from the unit, the sprite flashes, and a big hit (8 or more) shakes the board slightly. Reduced motion holds the numbers still and skips the shake.
2. **Spells leave trails in their Source**: embers for Fire, flakes for Frost, sparks for Lightning, droplets for Water, and so on, along the travel beat.
3. **Turn banners**: "Your turn · Round 3" and "The Archive moves" sweep across the board at each phase change.
4. **Style bounty**: bonus Ink after a fight for flair — +3 for each kill past the first in a single cast, +2 for each terrain reaction your spells set off, +5 for a fight won without losing HP — itemised on the loot screen. It rewards inventive spells, and the Merchant gives the Ink somewhere to go.
5. **Scouting on the map**: focusing or hovering a fight node shows who waits there ("Inkling ×2, Tide Acolyte"), so choosing a route is a real decision.

**Tests.** Map rules over hundreds of seeds at the new size, including the one-Merchant rule; Merchant and Cache purchases, refusals and Ink accounting; the style bounty from scripted event streams; scouting matches the fight you then enter; renderer draw calls for shadows, light pools, pip bars, floating numbers and banners through the recording context; the map screen's legend and scouting text. Browser check at desktop and 375px in both themes.

---

## 4. Testing strategy

| Layer | Tooling | What is asserted |
|---|---|---|
| Grammar | Vitest | every validation error, cost rows, the ten spells' exact prices, generated descriptions (snapshot), names |
| Resolution | Vitest | step order, queue order, each Seal, snapshot semantics, Paradox odds, determinism per seed |
| Terrain / statuses | Vitest | every reaction in the §3.2 table for Common Sources; escalators |
| Combat / AI | Vitest | interrupts, redirection, board invariants, encounter solutions as scripted tests |
| Run | Vitest | map constraints across many seeds, chamber validator, codex/insight accounting, save round-trip, one scripted full expedition |
| Renderer | Vitest + a recording 2D context | layer order, a mark per unit, Source patterns, intent weighting; animation timelines as pure data |
| Web components | Vitest + Testing Library | editor interactions incl. keyboard-only, preview rendering tiers, arena step-through |
| End to end | real browser via preview tools | each milestone's feature exercised and screenshotted |

---

## 5. Risks

| Risk | Mitigation |
|---|---|
| Resolution rewrite destabilizes a working core | Built alongside; old tests keep running until the retirement step |
| Editor drag-and-drop feels fiddly | dnd-kit, generous drop targets, keyboard path, M2 checkpoint for your review |
| Generated descriptions read badly for odd combinations | Snapshot tests across the ten spells and a fuzzed sample; lint flags awkward constructions |
| Scope creep beyond the slice | §9.1 of the design is the contract; deferred glyphs exist only as data |
| Next.js importing a sibling `src/` | Verified at the start of M2 before any UI is built; fallback is npm workspaces |
| **A canvas board loses keyboard and screen-reader access** | The DOM mirror in §M6.1 keeps the accessibility contract and the existing tests; the canvas is decoration over it, and I will run the board with the keyboard alone in a browser before M6 closes |
| **Animation hides state changes or slows turns** | Every animation is skippable, reduced motion is a first-class path, Tactical View is instant, and M5 is already measuring turn duration |
| **Save files churn while M4-M6 change state shapes** | One `schemaVersion`; an unreadable save is reported and discarded by choice, never half-migrated |
| Content volume in M4 (six chambers, a Warden, node screens) | Chambers are data with sockets, not code, and the Warden reuses the M3 intent and AI machinery |
