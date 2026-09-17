# Task Checklist — Spellcraft Tactics Core

Tracks execution of [implementation_plan.md](implementation_plan.md). Each phase ended with `npm test` green.

## Phase 0 — Approval
- [x] `implementation_plan.md` reviewed and approved
- [x] Stack decisions confirmed: TypeScript, square grid (hex-ready interface), headless core + ASCII harness

## Phase 1 — Foundation
- [x] package.json / tsconfig.json / vitest.config.ts
- [x] `core/result.ts`, `core/ids.ts`, `core/rng.ts` (mulberry32, seeded, forkable, serializable)
- [x] `core/eventBus.ts` (generic, ordered, replayable, re-entrancy guarded)
- [x] `grid/coords.ts`, `grid/topology.ts`, `grid/gridNode.ts`, `grid/grid.ts` (+ ASCII map loader)
- [x] `grid/los.ts` (supercover + elevation), `grid/cover.ts` (directional), `grid/path.ts`
- [x] Tests: RNG determinism and fork independence, LoS truth table, cover, pathing, terrain destruction

## Phase 2 — World & status
- [x] `entities/components.ts`, `entities/world.ts`, `entities/queries.ts`
- [x] `status/ids.ts`, `definition.ts`, `registry.ts`, `apply.ts`, `combos.ts`
- [x] Tests: all four stacking rules, hook ordering, expiry vs consumption, every elemental combo

## Phase 3 — Surfaces
- [x] `surfaces/surface.ts`, `surfaces/reactions.ts` (pure data)
- [x] `execution/surfaceSystem.ts` (creation, reactions, conduction flood, propagation)
- [x] Tests: full reaction table, conduction and its gaps, fire spread bounds, decay, contact

## Phase 4 — Spell engine
- [x] `spells/nodes.ts`, `effects.ts`, `predicates.ts`, `registries.ts`, `compiler.ts`, `validate.ts`
- [x] `content/tuning.ts`, `elements.ts`, `shapes.ts`, `modifiers.ts`, `infusions.ts`
- [x] Tests: cost/entropy arithmetic, superlinear forks, modifier escalation, infusion trade-offs, cost breakdown, every validation failure

## Phase 5 — Execution pipeline
- [x] `validation.ts`, `entropy.ts`, `pipeline.ts` (validate → commit → backlash → simulate)
- [x] `simulate.ts` (all seven shapes), `effects.ts`, `elementalHit.ts`, `triggers.ts`, `pending.ts`
- [x] `damage.ts`, `movement.ts`, `knockback.ts`
- [x] Tests: each rejection reason, resource commitment, backlash thresholds, knockback and collision, budget guards

## Phase 6 — The three showcase spells
- [x] `content/spells.demo.ts`: Glacial Ricochet, Igniting Chain Lightning, Collapsing Void Mine (+ 4 supporting spells)
- [x] Integration tests for all three end to end, plus a seeded event-stream determinism test

## Phase 7 — Combat loop & AI
- [x] `combat/actions.ts`, `combat/encounter.ts`
- [x] `ai/considerations.ts`, `ai/estimate.ts`, `ai/utilityAi.ts`, `ai/telegraph.ts`
- [x] Tests: forecasting, action selection, hazard exploitation, telegraph publish/execute, round structure, golden-seed battle, board invariants

## Phase 8 — Run shell
- [x] `run/nodeMap.ts`, `run/runState.ts`, `run/loot.ts`, `run/unlocks.ts`
- [x] Tests: connectivity over 25 seeds, forward-only edges, loot distribution, permadeath ledger

## Phase 9 — Prototype & docs
- [x] `demo/ascii.ts`, `demo/scenario.ts`, `demo/main.ts`; `npm run demo` verified end to end
- [x] `ARCHITECTURE.md` (deliverable 1), `README.md`

## Bugs found and fixed during verification
- [x] Re-entrant mine detonation — gravity pull moved bodies across the mine's own trigger radius mid-detonation, re-firing it. Pending effects are now retired before resolving. *(caught by the ASCII harness printing three detonations for one mine)*
- [x] A Safeguarded self-targeted spell could never be cast — the caster occupied its own target tile and tripped the friendly-fire gate.
- [x] Chain arcs jumped back to their own caster.
- [x] Units standing in pre-existing water were never made `wet` — contact is now re-applied each round, not only on entry.
- [x] The AI never attacked — movement was scored in absolute terms, so an ordinary tile beat a good shot.
- [x] The AI stalled at long range — `positioning` saturated to zero, leaving no gradient to follow toward the fight.
- [x] Projectile trajectories disagreed with the forecast the telegraph is drawn from — vectors now walk the aimed line before going ballistic.
- [x] A legal diagonal shot could expire before arriving — range is validated in Chebyshev but spent per supercover path tile.

## Final state
- [x] `npm test` — 200 passing across 10 suites
- [x] `npm run typecheck` — clean
- [x] `npm run demo` — runs to a decisive outcome
