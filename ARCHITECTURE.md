# System Architecture — Spellcraft Tactics Core

Deterministic, headless simulation core for a turn-based grid tactics roguelike built around a modular spell-crafting system. TypeScript (strict), Node, Vitest. Nothing in `src/` touches a DOM, a timer, or `Math.random()`.

---

## 1. Design principles

Four constraints shape everything below. Each one is enforced by the code, not by convention.

| Principle | What it means | How it is enforced |
|---|---|---|
| **Determinism** | A seed fully determines a run. | A seeded `Rng` is threaded through `SimContext`. There is no `Math.random()` in `src/`. Subsystems draw from `rng.fork('label')` so adding a roll in one place does not shift every other subsystem's sequence and invalidate recorded seeds. |
| **Events are the only output** | Systems mutate state and emit `GameEvent`s. The ASCII harness and the test suite both read *only* the event log. | If something happens but emits no event, it is invisible to the renderer — and the tests catch that, because they assert on events too. |
| **Content is data, not code** | Elements, statuses, surfaces, spell parts and enemies are plain objects in `src/content/`. | The engine has no branch that names a specific spell, status or element. Adding "Petrified" is a new object in an array. |
| **Explicit context** | Every system takes a `SimContext` argument. | No ambient singletons, no service locator. A test builds a context, runs one function, and reads the log. That is the entire testing strategy for combat. |

---

## 2. Layering

Dependencies point strictly downward.

```
demo/       ASCII harness (deliverable 3)
    |
run/        node map, run state, loot, permadeath ledger
    |
ai/         utility scoring, forecasting, telegraphs
    |
combat/     encounter scheduler, player/AI actions
    |
execution/  cast pipeline, simulation, damage, movement, surfaces-as-a-system
    |
sim/        SimContext, GameEvent union, damage packets, simulation budget
    |
spells/     node language, compiler, predicates, effects
status/     status definitions, registry, stacking, combos
surfaces/   surface data + reaction table (pure data, no World)
entities/   components + ECS-lite World
grid/       coordinates, LoS, cover, elevation, pathfinding
    |
core/       Result, ids, seeded Rng, generic EventBus
content/    pure data, consumed by every layer above it
```

Two placements are deliberate and worth calling out:

- **`surfaces/` holds data; `execution/surfaceSystem.ts` holds behaviour.** The reaction table is a readable matrix a designer can edit and a test can assert against without constructing a `World`. The system that mutates tiles lives with the other systems.
- **`sim/` sits above the domain leaves.** The `GameEvent` union references coordinates, statuses, surfaces and elements, so it cannot live in `core/`. `core/` holds only the generic `EventBus<E>`; `sim/` holds the concrete union.

---

## 3. Entity–Component breakdown

Entities are integers. Components are plain data in one `Map<EntityId, C>` per component on `World`. Systems are free functions over the maps they care about.

> **Why not a full archetype ECS?** Cache locality buys nothing at 24 units on a 12×12 board, and it costs a great deal of machinery. Component maps deliver the decoupling — a system declares its dependencies by which maps it reads — with none of the indirection.

| Component | Fields | Consumed by |
|---|---|---|
| `Position` | `coord` | everything; `World` maintains a reverse occupancy index |
| `Faction` | `team` | targeting legality, friendly fire, victory check |
| `Name` | `label`, `glyph` | narration, ASCII render. **Kept after death** so the log can still name a corpse |
| `Health` | `current`, `max`, `armor`, `resistances` | damage pipeline, AI threat estimation |
| `Resources` | `ap`, `apMax`, `mana`, `manaMax`, `heat`, `heatCapacity`, `heatDecay` | cast validation, movement, entropy |
| `Statuses` | `active: ActiveStatus[]` | status hooks, combos, incapacitation |
| `Caster` | `knownSpells`, `cooldowns` | cast validation, AI action enumeration |
| `Physique` | `mass`, `flags` | knockback distance and impact damage |
| `Intent` | `telegraph` | AI commit/execute, telegraph overlay |
| `Brain` | `profile`, `preferredRange`, `aggression` | utility scoring |

---

## 4. The spell matrix

A spell is a node graph. The **compiler** is the only place where crafting semantics become simulation parameters — nothing downstream ever re-reads the graph to work out a cost.

```
SpellDefinition
  shape      : ShapeNode      exactly one   projectile | beam | burst | remote_mine
                                            | lingering_zone | chain_arc | self_aura
  element    : ElementNode    exactly one   kinetic | cryo | pyro | toxic | voltage | void | radiant
  modifiers  : ModifierNode[] ordered       fork | bounce | homing | pierce | delay
                                            | gravity_pull | trigger | conditional
  infusions  : InfusionNode[] applied last  overcharge | efficient | long_barrel
                                            | safeguard | volatile
  sockets    : number         focus budget
```

### 4.1 Compilation

```
compileSpell(definition, registries) -> Result<CompiledSpell, CompileError[]>

  validateDefinition        structural: shape/modifier compatibility, socket budget,
                            parameter sanity, payload nesting depth
        |                   (returns EVERY error, not the first — the Workshop
        |                    marks all bad sockets at once)
        v
  base(shape)               mana, ap, entropy, power, range, radius, cooldown
        v
  x element                 mana/entropy/power multipliers, potency
        v
  + modifiers (in order)    flats applied before multipliers, so a multiplier always
                            acts on everything accumulated so far — this is what makes
                            node ORDER meaningful. Repeated modifiers of the same kind
                            escalate by TUNING.modifierEscalation ^ repeatIndex.
        v
  + infusions (last)        pure trade-offs on the finished spell's axes
        v
  entropy ceiling check     over TUNING.maxEntropyPerSpell -> refuses to compile
        v
  CompiledSpell { manaCost, apCost, entropy, range, areaOfEffect, power, cooldown,
                  targeting, requiresLineOfSight, friendlyFire, costBreakdown[] }
```

`costBreakdown` is a running ledger, one line per node, ending at the final cost — so the Workshop can answer "why does this cost 29 mana?" without re-deriving anything.

### 4.2 Conditional logic is data

Predicates and payloads are declarative ASTs (`{ kind: 'target_has_status', status: 'burning' }`), never user-supplied closures. That is what lets a crafted spell be serialized into a save file, rendered as readable text, diffed in a crafting UI, and — critically — **introspected by the enemy AI**, which must estimate what a spell will do before casting it.

---

## 5. The cast pipeline

```
castSpell(ctx, caster, spellId, targetCoord)
   |
   |  [1] VALIDATE ------------------------------------ Result<CastPlan, CastRejection>
   |      alive / not incapacitated / knows the spell / off cooldown
   |      AP + mana available / in range / line of sight / blinded
   |      target legality (entity-targeted shapes) / friendly-fire gate
   |      PURE — the AI and the UI call this to filter options, using exactly
   |      the code that will adjudicate the real cast
   v
   |  [2] COMMIT
   |      deduct AP and mana, set cooldown, heat += entropy
   |      Resources stay spent whatever happens next: a fizzle costs you the turn.
   |      That is the whole point of the entropy economy.
   v
   |  [3] BACKLASH (only when heat > capacity)
   |      risk = overheat x riskPerOverheat, capped at 0.95, drawn from rng.fork('backlash')
   |        fizzle      -> spell never leaves the caster's hands
   |        misfire     -> impact point scattered by up to 2 tiles
   |        surge       -> power x1.5, caster takes self-damage
   |        wild_surge  -> element rerolled, caster takes self-damage
   v
   |  [4] SIMULATE  (per shape)
   |      projectile/beam  step tile by tile: homing -> collision -> bounce -> fork
   |                       -> impact -> pierce -> expire
   |      burst/self_aura  immediate area resolution with distance falloff
   |      chain_arc        hit, then jump to nearest unhit legal target;
   |                       reach EXTENDS over conductive surfaces (a world rule,
   |                       not a property of any one spell); power decays per link
   |      remote_mine      schedule a PendingEffect for a later round
   |      lingering_zone   schedule a repeating PendingEffect
   v
   |  [5] RESOLVE  (every tile goes through `hitTile`)
   |      5a surface reacts FIRST, and its multiplier applies to the same hit
   |         (igniting an oil slick burns whoever is standing in it now)
   |      5b damage packet -> combos -> status hooks -> resistances -> armor
   |      5c element signature status + residue surface
   |      5d triggers: on_hit / on_kill / on_expire / on_tile_enter
   v
  CastReport { plan, backlash, events[] }
```

### 5.1 Expansion budget

A crafting game guarantees players will build `fork` feeding `fork` feeding `chain`. Rather than pretend it cannot happen, every expansion path draws from a shared per-cast `SimulationBudget` (`maxVectors`, `maxTriggerDepth`, `maxChainLinks`, `maxStepsPerVector`). Exhausting it emits `budget.exceeded`, so truncation is **visible in the log** rather than silently changing the outcome. Structurally, forked children never fork again — one split per cast, not one per vector per tile.

### 5.2 Damage ordering

`combos -> status hooks -> resistances -> armor`, and the order is load-bearing. Combos run first so amplification applies to the raw hit rather than to whatever survives armor; armor runs last so it is a flat floor rather than a multiplier on a multiplier. Every point of damage in the game passes through `applyDamage`.

---

## 6. Grid, surfaces and physics

- **Topology**: `GridTopology` interface; `SquareTopology` implemented (Chebyshev adjacency, 8 directions). A hex implementation drops in without touching LoS callers, spell shapes, or the AI — **but it is not written**, and nothing here pretends otherwise.
- **Line of sight**: supercover Bresenham (both orthogonal neighbours included at diagonal crossings, so a projectile cannot slip between two diagonally-touching walls). Symmetric. A tile occludes if it is strictly higher than *both* endpoints — shooting from a rooftop over a low wall works; shooting through a taller building does not. Smoke and steam block sight.
- **Cover**: directional. Cover comes from the tile the shot passes through on its way in, not from anything merely adjacent to the defender. An attacker one elevation band higher degrades cover by a step — which is the entire reason to climb.
- **Surfaces**: `water, oil, ice, fire, smoke, steam, toxic_cloud, void_rift`, each with fuel and lifetime. The `(surface × element)` reaction matrix is one readable table:

| | cryo | pyro | voltage | kinetic | radiant |
|---|---|---|---|---|---|
| **water** | → ice, roots occupant | → steam (blocks LoS) | conducts across the whole pool, ×1.5 | — | — |
| **oil** | — | → fire, ×1.4 | → fire | — | — |
| **ice** | — | → water | — | shatters | — |
| **fire** | extinguished | — | — | — | — |
| **toxic_cloud** | — | detonates | detonates | — | — |
| **void_rift** | — | — | — | — | purged |

- **Propagation** (round start) is deterministic — no spread rolls. A player must be able to look at a fire and know exactly which tiles it reaches next turn, or the environment stops being a tool and becomes a hazard you simply avoid. Fire is snapshotted before spreading, so a spark cannot cross the board in one round.
- **Kinetic displacement**: knockback resolves tile by tile. Momentum not spent on distance is spent on impact — `remainingDistance × impactDamagePerTile × (mass / referenceMass)` — and a body slammed into another hurts both. `Frozen + Kinetic` shatters.

---

## 7. Enemy AI

**Utility AI**, not a behaviour tree. The interesting question is not "which mode am I in" but "which of these forty board positions is worth the most", and a tree answers that badly.

```
enumerate   cast from here | move | move-then-cast from a reachable tile | wait
     |
score       OFFENCE (ceiling 1.0)
     |        0.55 x damage as a FRACTION of the victims' remaining health
     |        0.35 x lethal opportunity
     |        0.20 x hazard exploitation (frozen / wet / oiled / standing near fire)
     |      - 0.60 x friendly-fire risk
     |
     |      MOVEMENT (ceiling 0.55)
     |        scored as IMPROVEMENT over the tile the unit is already on,
     |        across positioning, cover, safety and self-preservation
     |
argmax      + seeded jitter from rng.fork('ai:<entity>:<round>') to break ties
     |        reproducibly
     v
Telegraph   published as readable data for round N+1
```

Two scoring rules were arrived at by watching the AI misbehave without them, and both are commented in the source:

1. **Movement is scored as improvement, not as an absolute.** Scoring a tile on its own merits means an ordinary tile scores ~0.5 and the unit shuffles forever instead of attacking.
2. **`positioning` decays reciprocally and never bottoms out.** A score that clamps to zero at long range leaves a distant unit with *no gradient to follow*, so approaching scores exactly as well as standing still and it never closes.

`move_cast` is evaluated by standing the unit on a candidate tile, scoring, and putting it back — nothing is emitted and no other component is touched. That hypothetical is the difference between an enemy that breaks cover to take a shot and one that shuffles.

### Commit-then-execute

Enemies decide on round N and act on round N+1, publishing the decision as data (`Telegraph { kind, moveTo, target, affectedTiles, estimatedDamage, description }`). This is the most important design choice in the combat layer:

- It converts every enemy turn from a surprise into a puzzle.
- It makes the AI testable — you can assert on what it *intends* without running the consequences.
- The telegraph is a **contract**. If the player steps out of the blast, the spell still fires at the telegraphed tile and hits nothing. Silently re-aiming would make the warning a lie.

One forecaster (`ai/estimate.ts`) feeds both the AI's scoring and the player's warning overlay, so the tiles shown can never disagree with the AI's own plan. It models the primary shape only: overestimating reach would make telegraphs lie, so secondary effects are a surprise in the player's favour.

---

## 8. Turn structure

```
ROUND START   surfaces propagate (contact, tick damage, fire spread, decay)
              pending effects fire (mines, delayed payloads, zones)
              AP refreshed, mana regenerated, cooldowns ticked
PLAYER PHASE  caller spends AP through combat/actions
ENEMY PHASE   per hostile, in id order:
                execute the telegraph published last round
                publish a new telegraph for next round
ROUND END     statuses tick down and expire, heat vents
```

Round 1 is therefore always telegraph-only: the player gets a free opening move and the first exchange is readable.

---

## 9. Deferred effects

Mines, delayed payloads and lingering zones outlive the cast that created them, living in `ctx.pending` and drained by the scheduler at round start.

Every path **retires an effect before resolving it**. This is not a stylistic choice: a mine whose payload moves bodies (gravity pull) re-enters the proximity trigger *from inside its own detonation*, and if it were still on the pending list it would detonate again for as long as it kept dragging people across its own radius. That bug was caught by the ASCII harness printing three detonations for one mine, and it is covered by a regression test.

Proximity detonation is wired to the `entity.moved` event rather than called from movement code, so `movement.ts` never has to know mines exist and any future source of movement triggers them automatically.

---

## 10. Roguelike shell

`run/` is intentionally thin: a seeded branching node map (edges never cross — a route the player cannot trace by eye is a lottery, not a choice), run state, loot tables weighted toward the parts that *recombine*, permadeath, and an `UnlockLedger` of archetypes, socket budget and research. Knowledge is the only thing that survives a death, which is what makes the loop work.

**Out of scope for this pass** (stated plainly rather than implied): Workshop and map UI, save-file persistence, art, audio, networking, hex topology. The Workshop is exposed as a headless API that a React view can drive later.

---

## 11. Testing strategy

199 tests. The pattern is uniform: build a `SimContext`, run one system, assert on the event log.

| Suite | Covers |
|---|---|
| `core.rng` | seed reproducibility, **fork-stream independence**, bounds, weights |
| `grid` | LoS truth table incl. elevation and smoke, symmetry, directional cover, pathing, elevation climb limits, terrain destruction |
| `status` | all four stacking rules, hook ordering, expiry vs consumption, every elemental combo, damage-pipeline ordering |
| `surfaces` | the full reaction table, conduction flood and its gaps, fire spread bounds, decay, contact |
| `spells.compiler` | cost/entropy arithmetic, superlinear fork pricing, modifier escalation, infusion trade-offs, breakdown correctness, every validation failure |
| `execution` | each rejection reason, resource commitment, backlash thresholds, knockback and collision, budget guards, all seven shapes |
| `spells.demo` | the three showcase spells end to end, plus the mine re-entrancy regression |
| `ai` | forecasting, action selection, hazard exploitation, telegraph publish/execute, the telegraph-as-contract property |
| `combat` | round structure, cooldowns, victory, golden-seed determinism, and invariants (no two entities on a tile, nothing ever moved into a wall) |
| `run` | map connectivity for 25 seeds, forward-only edges, loot distribution, permadeath ledger |

Four bugs in `src/` were found by these tests rather than by inspection, and all four are now covered by regressions: the re-entrant mine detonation, a Safeguarded self-aura that could never be cast, a chain arc that jumped back to its own caster, and units standing in pre-existing water never becoming wet.
