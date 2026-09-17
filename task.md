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
- [ ] Folio map, chambers and validator, objectives
- [ ] Node flows, loot, Ink, Margin Notes, grimoire slots
- [ ] Codex, Insight, Discipline, Post-Mortem
- [ ] Drowned Lexicon Warden

## M5 — Onboarding and playtest readiness
- [ ] Apprentice mode and scripted first encounters
- [ ] Local playtest telemetry
- [ ] Accessibility pass
