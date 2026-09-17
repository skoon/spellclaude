# Implementation Plan — PALIMPSEST Vertical Slice 0

**Status:** awaiting review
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

### M4 — Expedition shell

- Folio map (7 layers) with the design's path constraints.
- Chamber templates (6) with sockets and the generation validator; squad threat budget; Rout / Survive / Protect objectives.
- Node flows: Skirmish, Elite, Discovery, Scriptorium (full rewrite + rest), Warden.
- Loot, Satchel limit, Ink, Margin Notes, grimoire slots.
- Codex (reactions, enemies, glyphs), Insight, one extra Discipline, Post-Mortem with the killing chain.
- **The Drowned Lexicon** Warden encounter.

### M5 — Onboarding and playtest readiness

- Apprentice mode progressive disclosure (the design's §8.4 table), scripted first three encounters, in-context hints.
- Local playtest telemetry for the §9.1 success measures, exportable as JSON — no network.
- Accessibility pass: keyboard-complete, colour-independent patterns verified, reduced motion.

---

## 4. Testing strategy

| Layer | Tooling | What is asserted |
|---|---|---|
| Grammar | Vitest | every validation error, cost rows, the ten spells' exact prices, generated descriptions (snapshot), names |
| Resolution | Vitest | step order, queue order, each Seal, snapshot semantics, Paradox odds, determinism per seed |
| Terrain / statuses | Vitest | every reaction in the §3.2 table for Common Sources; escalators |
| Combat / AI | Vitest | interrupts, redirection, board invariants, encounter solutions as scripted tests |
| Run | Vitest | map constraints across many seeds, chamber validator, codex/insight accounting |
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
