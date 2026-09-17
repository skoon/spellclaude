# Implementation Plan — Spellcraft Tactics Core

**Status:** awaiting review
**Target:** deterministic, headless, fully-tested simulation core for a turn-based grid tactics roguelike built around a modular spell-crafting engine.

---

## 0. Stack decisions (defaults chosen — flag if you disagree)

| Decision | Choice | Rationale |
|---|---|---|
| Language | **TypeScript (strict)**, Node 26, npm | Matches your frontend standard; the eventual Workshop/grid UI is React, and a TS core is directly importable by it. No transpile boundary, no FFI. |
| Test runner | **Vitest** | Zero-config TS, fast watch, good assertion ergonomics. |
| Rendering | **None in core.** Headless sim + an ASCII harness (`npm run demo`) | The ask is "core architecture". Core emits a typed event stream; a React/canvas view later is a pure subscriber. Nothing in `src/` touches a DOM. |
| Grid topology | **Square grid**, behind a `GridTopology` interface | Chebyshev adjacency + supercover Bresenham LoS. Hex becomes a second implementor of the same interface — I will not claim hex support that isn't built. |
| Determinism | **Seeded PRNG threaded through all state** (mulberry32) | Roguelike reproducibility, and every test can assert exact outcomes instead of ranges. No `Math.random()` anywhere in `src/`. |
| Entity model | **ECS-lite**: integer `EntityId` + typed component maps | A full archetype ECS is over-engineering at ~24 units per encounter. Component maps give the decoupling without the machinery. |

---

## 1. System architecture

### 1.1 Layering (strict, one-way dependencies)

```
content/   spell parts, elements, statuses, enemy archetypes   (data only)
    |
run/       node map, run state, permadeath, unlock ledger
    |
ai/        utility scorer, telegraph publication
    |
combat/    encounter, turn scheduler, AP/Mana economy
    |
execution/ cast pipeline: validate -> commit -> simulate -> resolve
    |
spells/    node types, SpellDefinition, compiler (cost/entropy metadata)
status/    StatusEffectRegistry + hooks
surfaces/  surface layer, reaction matrix, propagation
entities/  components + world store
grid/      coords, GridNode, LoS, cover, elevation, pathing
    |
core/      ids, Result<T,E>, seeded RNG, typed EventBus, clock
```

Lower layers never import upward.

### 1.2 Entity–Component breakdown

Components are plain data stored in `Map<EntityId, C>` on `World`:

- `Position { x, y }`
- `Faction { team: 'player' | 'hostile' | 'neutral' }`
- `Health { current, max, armor }`
- `Resources { ap, apMax, mana, manaMax, heat, heatCapacity }`
- `Statuses { active: ActiveStatus[] }`
- `Caster { knownSpells: SpellId[], cooldowns: Map<SpellId, number> }`
- `Physique { mass, flags: Flammable | Conductive | Ethereal | Grounded }` — drives knockback and elemental interaction
- `Intent { telegraph: Telegraph | null }` — enemy next-turn commitment
- `Brain { profile: AiProfileId }`

Systems are free functions `(world, ...args) => GameEvent[]`. No inheritance, no god objects.

### 1.3 Cast pipeline (flow)

```
castSpell(world, casterId, compiledSpell, targetCoord)
        |
 [1] VALIDATE ......... Result<CastPlan, CastError>
        |  range / LoS / AP / mana / cooldown / target legality / friendly-fire gate
        v
 [2] COMMIT ........... deduct AP + mana; heat += entropy
        |  if heat > capacity -> backlash roll (seeded, weighted by overage)
        |     outcomes: Fizzle | Misfire(retarget) | Surge(amplify + self-damage) | WildSurge(reroll element)
        v
 [3] SIMULATE ......... shape emits Vector[]; step tile-by-tile
        |  per step: LoS/cover occlusion, elevation, collision (unit | wall | surface)
        |  modifier hooks: onStep, onImpact, onExpire -> may emit child Vectors
        |  guarded by a global emission budget (maxVectors, maxDepth) -> no infinite fork
        v
 [4] RESOLVE .......... ordered, deterministic
        |  4a damage packet -> element pipeline (resistances, surface amplifiers)
        |  4b status application (registry, stacking rules)
        |  4c surface creation + reaction matrix
        |  4d combo consumption (Frozen + Kinetic -> Shatter)
        |  4e triggers: OnHit / OnKill / OnExpire / OnTileEnter / OnMove
        |     -> deferred queue, drained to a fixed depth (chain-reaction safe)
        v
 GameEvent[]  (the sole output; renderer and tests both consume this)
```

### 1.4 Turn structure

Into-the-Breach-style **commit/execute**: enemies choose and *publish* a telegraph on turn N, then execute it on turn N+1. This makes AI legible to the player, gives counterplay real teeth, and makes the AI testable as a pure function.

```
Round:
  onRoundStart -> surface propagation (fire spread, steam dissipation), heat decay
  Player phase  -> AP spend: move / cast / wait
  Enemy phase   -> execute published telegraphs, then publish next telegraphs
  onRoundEnd    -> status ticks, cooldowns, death resolution
```

---

## 2. Spell-crafting engine

### 2.1 Node model

```ts
SpellDefinition {
  id, name,
  shape:     ShapeNode,        // exactly one
  element:   ElementNode,      // exactly one
  modifiers: ModifierNode[],   // ordered; order is semantically meaningful
  infusions: InfusionNode[]    // meta-parameter trades
}
```

- **Shapes**: `Projectile`, `Beam`, `Burst`, `RemoteMine`, `LingeringZone`, `ChainArc`, `SelfAura`
- **Elements**: `Kinetic`, `Cryo`, `Pyro`, `Toxic`, `Voltage`, `Void`, `Radiant`
- **Modifiers**: `Fork`, `Bounce`, `Homing`, `Orbit`, `Pierce`, `Delay`, `GravityPull`, `OnKill:*`, `OnExpire:*`, `Conditional(predicate -> effect)`
- **Infusions**: `Overcharge` (+power, +entropy), `Efficient` (−mana, +cooldown), `LongBarrel` (+range, +mana), `Safeguard` (friendly fire off, +mana), `Volatile` (−cooldown, +entropy variance)

Conditional logic is a small declarative predicate AST (e.g. `targetHasStatus('Burning')`), **not** user-supplied callbacks — so it is serializable, savable, and inspectable by the AI.

### 2.2 Compiler

`compileSpell(def, registries) => Result<CompiledSpell, CompileError[]>` derives `manaCost`, `apCost`, `entropy`, `range`, `areaOfEffect`, `power`, `cooldown`, plus a `costBreakdown` so the Workshop UI can answer "why does this cost 14 mana?".

Formula: `base(shape)` → `× elementMultiplier` → `+ Σ modifier flat/mult` (escalating cost per repeated modifier) → infusion transforms applied last.

Validation rejects: incompatible shape/modifier pairs (`Bounce` on `SelfAura`), modifier count over the focus's socket limit, trigger cycles, entropy over a hard ceiling.

### 2.3 The three demo spells (deliverable #2)

1. **Glacial Ricochet** — `Projectile + Cryo + Bounce(2) + OnExpire(Burst: Cryo, AoE 2)`: ricochets off walls, chills/freezes, detonates into a Frost Nova on death.
2. **Igniting Chain Lightning** — `ChainArc + Voltage + Conditional(targetWet -> +chainRange, +power) + OnHit(ApplyIgnite)`: arcs between targets, jumps further through water, leaves them burning.
3. **Collapsing Void Mine** — `RemoteMine + Void + Delay(1 round) + GravityPull(radius 3) + OnExpire(Burst: Void)`: arms, drags everything inward, then implodes. Exercises deferred triggers, forced movement, and OnTileEnter surface interaction.

---

## 3. Grid, surfaces, physics

- `GridNode { coord, terrain, elevation, surface, occupant, cover, blocksLoS, blocksMove, flammable, destructible, hp }`
- LoS: supercover Bresenham + elevation rule (higher ground sees over Half cover) + `blocksLoS` surfaces such as Smoke.
- Cover: `None | Half (-2 acc / -25% dmg) | Full (blocks) | Destructible (hp)`, evaluated per incoming vector direction.
- Surfaces: `Water, Oil, Ice, Fire, Smoke, Steam, ToxicCloud, VoidRift`, each with `amount` (fuel) and lifetime.
- Reaction matrix `(surface × element) -> { newSurface, statusOnOccupant, damageMultiplier, spread }`:
  - Water × Cryo → Ice (Slippery); Water × Voltage → conduct across all connected water tiles; Water × Pyro → Steam (blocks LoS), water consumed
  - Oil × Pyro → Fire, spreads to adjacent flammable tiles
  - ToxicCloud × Pyro → detonation
  - Fire × Cryo → extinguish; Fire ticks damage and consumes flammable terrain
- Kinetic displacement: knockback resolves tile-by-tile; impact into a wall or unit deals `mass × remainingDistance` to both; a `Frozen` target struck by `Kinetic` **Shatters** (bonus damage, status consumed).

---

## 4. Enemy AI

**Utility AI**, not a behavior tree — a better fit for "score every option on a grid".

```
enumerate candidate actions (move to reachable tile | cast known spell at legal target | wait)
  -> score each with weighted considerations, normalized 0..1 and response-curved:
       lethalOpportunity, expectedDamage, selfPreservation, hazardAvoidance,
       hazardExploitation (push player into fire / freeze then shatter),
       coverValue, positioning, friendlyFireRisk, telegraphAvoidance
  -> argmax (seeded tiebreak) -> publish Telegraph { kind, tiles[], estimatedDamage, round }
```

Telegraphs are plain data, drawn by the harness as overlay glyphs and readable by the player's own planning.

---

## 5. Roguelike shell (thin, deliberately)

`run/` gets: a seeded branching node map (FTL/Slay-the-Spire style, weighted node types: Combat / Elite / Anomaly / Workshop / Rest / Boss), run state, loot tables for glyphs/catalysts/infusers/foci, permadeath reset, and a persistent `UnlockLedger` (archetypes, socket count, research nodes).

**Explicitly out of scope for this pass:** any UI for the Workshop or map, save-file persistence to disk, art/audio, networking. The Workshop is exposed as a headless API (`craft`, `validate`, `preview`) that a React view drives later.

---

## 6. File map

```
package.json, tsconfig.json, vitest.config.ts
ARCHITECTURE.md            <- deliverable #1 (EC breakdown + pipeline diagrams)
README.md                  <- how to run the demo and the tests
implementation_plan.md, task.md

src/core/       rng.ts, result.ts, ids.ts, events.ts, eventBus.ts
src/grid/       coords.ts, topology.ts, gridNode.ts, grid.ts, los.ts, cover.ts, path.ts
src/entities/   components.ts, world.ts, queries.ts
src/surfaces/   surface.ts, reactions.ts, propagation.ts
src/status/     definition.ts, registry.ts, apply.ts, combos.ts
src/spells/     nodes.ts, definition.ts, registries.ts, compiler.ts, validate.ts, predicates.ts
src/execution/  pipeline.ts, validation.ts, commit.ts, entropy.ts, simulate.ts, resolve.ts,
                triggers.ts, damage.ts, knockback.ts
src/combat/     encounter.ts, turnScheduler.ts, actions.ts
src/ai/         considerations.ts, utilityAi.ts, telegraph.ts
src/run/        nodeMap.ts, runState.ts, loot.ts, unlocks.ts
src/content/    tuning.ts, elements.ts, shapes.ts, modifiers.ts, infusions.ts, statuses.ts,
                spells.demo.ts, enemies.ts, encounters.ts
src/demo/       ascii.ts, scenario.ts, main.ts       <- deliverable #3

tests/          per-module unit tests, integration tests for the 3 demo spells,
                and a golden-seed full-encounter test
```

## 7. Phases (each ends green: `npm test` passes)

1. **Foundation** — package/tsconfig/vitest, `core/` (RNG, Result, EventBus), `grid/` (coords, LoS, cover, elevation). Tests: LoS truth table, cover, deterministic RNG.
2. **World & status** — components, World store, StatusEffectRegistry with stacking and tick hooks, combos. Tests: stacking rules, tick ordering, Frozen + Kinetic shatter.
3. **Surfaces** — surface layer, reaction matrix, fire spread / steam / conduction propagation. Tests: each reaction pair, water-conduction flood, fire spread bounds.
4. **Spell engine** — nodes, registries, compiler, validation, predicates. Tests: cost and entropy math, invalid combos rejected, cost breakdown correctness.
5. **Execution pipeline** — validate / commit / entropy + backlash / simulate / resolve / triggers / damage / knockback. Tests: each stage isolated, budget guards, deferred trigger depth.
6. **The three spells** — content plus integration tests asserting exact event streams under a fixed seed.
7. **Combat loop + AI** — encounter, scheduler, actions, utility AI, telegraphs. Tests: AI picks the hazard-exploit play; telegraph published then executed.
8. **Run shell** — node map, loot, unlocks, permadeath. Tests: map connectivity, seeded reproducibility.
9. **ASCII prototype + docs** — `npm run demo`, ARCHITECTURE.md, README. Verified by actually running it and pasting the output.

## 8. Risks I will flag rather than hide

- **Recursive modifiers** (Fork of Fork of Chain) are a combinatorial bomb. Mitigation: a hard `maxVectors` / `maxTriggerDepth` budget in `SimulationBudget`, surfaced as an event when clipped rather than silently truncated.
- **Balance numbers are placeholders.** The formulas are structured and tunable; the constants are first-pass and all live in `content/tuning.ts`.
- **Hex is interface-only.** Stated plainly, not faked.
- Fire and conduction propagation are O(tiles) flood fills per round — fine at 12×12, worth revisiting if maps grow large.
