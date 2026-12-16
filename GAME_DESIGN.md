# PALIMPSEST — Game Design Document

*A turn-based tactical roguelike about rewriting the laws of magic.*

Working title. Version 0.1, built on the existing deterministic simulation core in `src/`. Sections 1–4 and 6–9 answer the eight requested deliverables; section 5 covers world and presentation.

---

## Pitch

The Concordance wrote sorcery down. Every law of magic — how fire spreads, how weight falls, how an hour passes — was a sentence in a single grammar called the Canon. Then the last Archscribe tried to write a sentence that contradicted itself, and the Canon shattered.

You are an **Apostate**: a scribe cast out for writing spells nobody licensed. Now you are the only one willing to walk into the ruins, pick up the broken fragments of the Canon, and write new sentences with them.

**Spells are sentences.** A spell is built from five kinds of glyph — what it is made of, what shape it takes, how it moves, when it echoes, and how it is inflected — and every spell you build reads back to you as a plain sentence:

> *Hurl a shard of frost. On impact, freeze the ground around it. If the target was already frozen, shatter it into three piercing splinters.*

That sentence is not flavour text written over the mechanics. It is generated from the mechanics, and it is exactly what will happen.

### Pillars

1. **You author, you don't pick.** There is no skill tree of spells to unlock. The spell editor is the character sheet, the loot screen and the build.
2. **Every rule is visible.** Combat is deterministic. The single source of randomness in a fight — Paradox — is always shown with its exact odds before you commit.
3. **The board is a reagent.** Water, ice, smoke, ledges and enemies' own attacks are ingredients. The best spell is often the one that makes the room do the work.
4. **Knowledge is the progression.** Nothing permanent makes you stronger. What carries between runs is what you have learned — recorded in your Codex, and surfaced back into your spell previews.

---

## 1. Core gameplay loop and what makes it distinctive

### 1.1 The loops

```mermaid
flowchart LR
    subgraph Turn["Turn (≈30–45 s)"]
      A[Read enemy intents] --> B[Plan a combination]
      B --> C[Move / cast / interact]
      C --> D[Watch the chain resolve]
      D --> A
    end
    subgraph Encounter["Encounter (≈8–12 min)"]
      E[Enter chamber] --> Turn --> F[Recover glyphs + Ink]
      F --> G[Margin Note: one quick revision]
    end
    subgraph Run["Expedition (≈60–90 min)"]
      H[Choose a route on the Folio map] --> Encounter
      Encounter --> I[Scriptorium: dismantle, rewrite, test]
      I --> H
      H --> J[Warden]
    end
    subgraph Meta["Between runs"]
      K[Codex records reactions, enemies, glyphs] --> L[Spend Insight on Disciplines & Heresies]
      L --> M[New starting kits and rules — never raw stats]
    end
    Run --> Meta --> Run
```

| Loop | Player verb | What it rewards |
|---|---|---|
| **Turn** | read intents → combine → resolve | positioning, sequencing, exploiting terrain |
| **Encounter** | survive an objective with four prepared spells | adaptation within a fixed grimoire |
| **Expedition** | route, loot, rewrite, test | recombination and resource judgment |
| **Meta** | record, research, choose a Discipline | knowledge — the only thing that survives death |

### 1.2 What makes it distinctive

**The grammar is the game.** Most spell-crafting games bolt a crafting screen onto a combat game. Here the combat is designed *as the output of* a small spell language: every Form, Source and Behavior was chosen because it composes with the others and with the board. There are 48 glyphs in the full game; the depth comes from their products, not their count.

**Descriptions are generated, not written.** Because a spell is a sentence in a grammar, the game can always say what it does in words. The description, the targeting preview, the cost breakdown and the enemy AI's threat estimate all read from the same data. They cannot disagree.

**Deterministic tactics with one declared gamble.** Enemies show their intentions a round in advance. Damage, displacement, terrain and chained effects are all previewed exactly. The only uncertain outcome in combat is Paradox — what happens when you push a spell past what your composure can hold — and its odds are printed on the cast button. Players learn to treat risk as a resource they choose to spend.

**A notebook, not a skill tree.** Failed runs fill the Codex: reactions you witnessed, enemy patterns, glyphs you touched. That knowledge flows straight back into the game as better previews and new starting options. A veteran is stronger because they know more, and a new player watching over their shoulder could learn the same thing.

---

## 2. Spell construction

### 2.1 Anatomy of an incantation

An **incantation** is one required **primary clause** plus up to three **linked clauses**.

```
PRIMARY CLAUSE   [Form] of [Source]   + up to 2 Behaviors   + up to 3 Inflections

LINKED CLAUSE    [Trigger] ( + optional Condition, optionally Consuming )
                 → [Form] of [Source] + up to 2 Behaviors + up to 3 Inflections
```

Structural limits, all enforced by the editor with the reason shown:

| Limit | Value | Why |
|---|---|---|
| Behaviors per clause | 2, no duplicates | keeps geometry readable; removes stacking exploits |
| Inflections per clause | 3, no duplicates | same |
| Linked clauses per incantation | 3 | a sentence the player can hold in their head |
| Link depth | 2 (a linked clause may itself have one linked clause) | enough for "if… then… and then…", not a program |
| Prepared spells (Grimoire) | 4 at run start, 6 maximum | forces a toolkit, not a single spell |

A glyph is a physical item. Each glyph can be socketed into only one spell at a time, so owning one Chain glyph means deciding which spell gets to chain.

### 2.2 The five glyph families

The glyph families map onto grammar, which is also the fiction: the Canon was a language, and its fragments still behave like parts of speech.

| Family | Grammar | Decides | Count |
|---|---|---|---|
| **Source** | noun — *what it is made of* | damage type, status, terrain, natural law | 12 |
| **Form** | vessel — *what shape it takes* | geometry, targeting, AP cost, duration | 10 |
| **Behavior** | verb — *how it moves* | trajectory and multiplication | 9 |
| **Trigger** | conjunction — *when it echoes* | when a linked clause fires | 6 |
| **Inflection** | modifier — *how it is said* | range, area, duration, potency, targeting, terrain, efficiency | 12 |

---

### 2.3 Sources

Each Source has four properties. A **bane** is the status it inflicts on enemies. Three Sources — Life, Shadow and Time — also have a **boon** they give instead when they touch an ally. Its **imprint** is the terrain it leaves when told to. Its **law** is the one rule that makes it unlike the others.

| Source | Mana | Instab. | Potency | Bane / *Boon* | Imprint | Law |
|---|---|---|---|---|---|---|
| **Fire** | +1 | +1 | +1 | Burning | Flames | Ignites Oil, Ink and Overgrowth. Evaporates Puddles into Steam. Thaws Frozen. |
| **Frost** | +0 | +0 | +0 | Chill → Frozen | Ice | A Wet target reaches Frozen instantly. Freezes Puddles and everyone standing in them. |
| **Lightning** | +1 | +1 | +2 | Shocked | Charged ground | Deals +2 to Wet targets. Chains and conducts through Wet units, Puddles and metal. |
| **Stone** | +0 | +0 | +1 | Staggered | Rubble | Shatters Frozen targets for double damage. Stone shields and walls ground Lightning. |
| **Wind** | +0 | +0 | −2 | *(none)* | Gust lane | Every hit pushes **at least** 1 tile (it does not add to a Form's own push). Moves air-layer effects 2 tiles. Fans Burning into adjacent units. |
| **Water** | +0 | +0 | −3 | Wet | Puddle | Extinguishes Flames and Burning. The universal setup Source. |
| **Life** | +1 | +0 | heals | Rooted / *Mending* | Overgrowth | Deals no damage. Heals allies by its potency. Cleanses Rot and Blight. |
| **Decay** | +1 | +1 | −2 | Rot | Blight | Rot blocks healing. Erodes cover and shields. Burning Blight releases a Miasma burst. |
| **Light** | +1 | +1 | +0 | Exposed | Consecrated | Dispels Darkness and Shrouded. Beams refract through Ice and glass. |
| **Shadow** | +1 | +1 | +0 | Blinded / *Shrouded* | Darkness | Shadow damage ignores cover and bypasses shields. |
| **Gravity** | +2 | +2 | −2 | Lifted | Well | Displacement it causes can pull as well as push. Falls deal damage. |
| **Time** | +2 | +3 | −3 | Slowed / *Hastened* | Stasis | Delays enemy intents. Freezes durations and delayed effects. |

The first six are the **Common Sources** every Discipline can start with. The last six are **Lost Sources**, found in play. They cost more instability because the Canon resists them — which is the fiction explaining a balance rule.

#### Statuses

Statuses are **binary** — present or absent, never a number to track — with exactly two exceptions, Chill and Rot, which escalate.

| Status | Effect | Duration | Ends early when |
|---|---|---|---|
| **Burning** | 3 damage at the start of its turn | 2 rounds | Wet, Water, Frost |
| **Chill** *(1–2)* | At 2 stacks becomes **Frozen** | 2 rounds | Fire |
| **Frozen** | Skips its next turn; its intent is **cancelled**. Stone hits deal ×2 | 1 round | Fire (no bonus) |
| **Shocked** | Cannot Stride on its next turn. Breaks channels and concentration | 1 round | — |
| **Staggered** | The next displacement against it travels +1 tile, and its collision damage doubles | until displaced | — |
| **Wet** | Lightning +2 and chains reach +2 tiles. Frost freezes instantly. Fire damage halved | 2 rounds | Fire, Flames |
| **Rooted** | Cannot Stride | 1 round | — |
| **Rot** *(1–5)* | Loses 1 HP per stack at turn start. Cannot be healed | until cleansed | Life |
| **Exposed** | Takes +2 from every hit. Gains no benefit from cover or Shrouded | 2 rounds | — |
| **Blinded** | Cannot target tiles more than 2 away; intents aimed further fizzle | 1 round | Light |
| **Lifted** | Floats: cannot Stride, ignores ground terrain, has no cover, displacement doubled. Falls at the end of its next turn for 2 damage (+2 per elevation level dropped) | 1 turn | lands |
| **Slowed** | Its intent is delayed one round and gains **Pent-Up** (+2 potency). Can be delayed only once per intent | 1 round | — |
| *Mending* | Heals 3 at turn start | 2 rounds | Rot |
| *Shrouded* | Cannot be targeted from more than 2 tiles away. Ends when it deals damage | 2 rounds | Light |
| *Hastened* | +1 AP on its next turn | next turn | — |

**Anchored** units (Wardens, some elites, heavy constructs) cannot be Lifted and suffer 1 less tile of displacement. They are marked with an anchor icon and are never immune to anything else.

---

### 2.4 Forms

A Form turns a Source into geometry. Every Form works with every Source; the rules in §2.4.1 cover the less obvious pairings.

| Form | AP | Mana | Instab. | Potency | Reach | Footprint | Lasts | CD |
|---|---|---|---|---|---|---|---|---|
| **Projectile** | 1 | 2 | 1 | 6 | 6 | first unit or obstacle on the line | instant | 0 |
| **Beam** | 2 | 4 | 2 | 5 | self | every unit on a 5-tile line; stops at walls | instant | 0 |
| **Cone** | 1 | 3 | 1 | 4 | self | 90° cone, 3 deep (9 tiles) | instant | 0 |
| **Wave** | 2 | 4 | 2 | 3 | self | 3-wide front that sweeps 4 tiles, pushing 1 | instant | 1 |
| **Wall** | 1 | 3 | 1 | 3 | 4 | 3-tile line, perpendicular to aim | 2 rounds | 1 |
| **Zone** | 2 | 4 | 2 | 3 / round | 5 | 3×3 | 2 rounds | 1 |
| **Trap** | 1 | 2 | 1 | 8 | 3 | 1 tile, hidden until sprung | ≤ 3 rounds | 0 |
| **Shield** | 1 | 3 | 1 | absorbs 8 | self / adjacent ally | one unit | 2 rounds | 1 |
| **Enchantment** | 1 | 2 | 0 | 4 per strike | self | your next 3 Basic Strikes | until spent | 1 |
| **Summon** | 3 | 6 | 3 | 3 per action | 3 | a 10-HP construct | 3 rounds | 3 |

Traps spring on **any** unit that enters the tile, yours included. Enemies see a trap only if they have **Sense** and are within 2 tiles of it.

#### 2.4.1 Form × Source rules

Rather than 120 bespoke pairings, three Forms follow short generic rules with a few named exceptions.

**Walls.** A Wall is three tiles of its Source raised on end.
- *Solid walls* — Stone, Frost, Life — block movement. Stone also blocks line of sight and projectiles; Frost blocks projectiles but not sight (ice is clear); Life blocks movement only and burns.
- *Curtains* — every other Source — can be crossed. Crossing costs the unit that Source's bane plus the wall's potency. Shadow curtains block sight. Wind curtains push crossers back and deflect the first projectile each round.

**Shields.** A Shield absorbs 8 damage. Any unit that damages the bearer *from an adjacent tile* suffers the Shield's bane. Life, Shadow and Time shields also grant their boon to the bearer. Stone and Gravity shields **anchor** the bearer against displacement. Shadow damage ignores shields entirely.

**Summons.** A construct has 10 HP, occupies a tile, and counts as your ally for friendly fire. It acts automatically **after your turn**, with no input from you: it applies its clause to one adjacent enemy, or — if its Source has a boon — to one adjacent ally when no enemy is in reach. It does not move unless it has a movement Behavior. You may have at most two constructs.

**Enchantments.** Your Basic Strike (1 AP, adjacent, 2 damage) is replaced by the enchantment's clause for three strikes.

---

### 2.5 Behaviors

| Behavior | Mana | Instab. | Effect |
|---|---|---|---|
| **Bounce** | +1 | +1 | Reflects off walls and obstacles up to 2 times |
| **Pierce** | +2 | +1 | Continues through up to 2 units |
| **Split** | +2 | +2 | At impact or end of travel, becomes 3 copies spread ±45°, each at half potency and reach 3 |
| **Chain** | +3 | +2 | Jumps from the last unit hit to 2 more units within 3 tiles; each link deals 75% of the previous (rounded down) |
| **Orbit** | +2 | +1 | Circles its anchor at radius 1 for 2 rounds, affecting each unit it passes once per round |
| **Home** | +2 | +1 | Steers toward the nearest enemy each tile; −1 potency |
| **Linger** | +2 | +1 | Leaves a single-tile Zone of its Source on each tile it affected, for 2 rounds |
| **Expand** | +3 | +2 | Area grows by 1 each round, to a maximum of +2 |
| **Return** | +1 | +1 | After finishing, travels back to the caster's current tile, affecting units on the way (never the same unit twice per pass) |

#### Compatibility

Cells marked ✓ are legal. A dash means the Behavior has no meaning for that Form, and the editor greys it out with the reason.

| Form | Bounce | Pierce | Split | Chain | Orbit | Home | Linger | Expand | Return |
|---|---|---|---|---|---|---|---|---|---|
| Projectile | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| Beam | ✓ | *inherent* | ✓ | ✓ | — | — | ✓ | ✓ *(length)* | — |
| Cone | — | — | — | ✓ | — | — | ✓ | ✓ | — |
| Wave | ✓ | ✓ | ✓ | — | — | ✓ | ✓ | ✓ | ✓ |
| Wall | — | — | — | — | ✓ *(swings around caster)* | — | *inherent* | ✓ | — |
| Zone | — | — | ✓ *(on expiry)* | — | ✓ *(follows caster)* | ✓ *(drifts 1/round)* | *inherent* | ✓ | — |
| Trap | — | — | ✓ | ✓ *(sets off traps within 3)* | — | ✓ *(creeps 1/round)* | ✓ | ✓ *(trigger radius)* | — |
| Shield | — | — | — | ✓ *(retaliation chains)* | ✓ *(becomes a ring)* | — | — | ✓ *(aura)* | — |
| Enchantment | — | ✓ *(reach 2)* | ✓ *(cleave)* | ✓ | — | — | ✓ | — | ✓ |
| Summon | — | — | ✓ *(on death)* | — | ✓ | ✓ | ✓ *(trail)* | — | ✓ |

---

### 2.6 Triggers and conditions

A linked clause fires when its **Trigger** happens, from an **anchor**, in an **aim** direction.

| Trigger | Mana | Instab. | Fires when | Anchor |
|---|---|---|---|---|
| **On Cast** | +0 | +0 | the primary clause begins | the caster |
| **On Impact** | +0 | +1 | the primary first affects a unit or obstacle | the impact tile and unit |
| **On Movement** | +1 | +1 | a unit affected by the primary moves (once per unit per round) | that unit, on its new tile |
| **On Taking Damage** | +1 | +1 | a unit protected or afflicted by the primary takes damage (once per round) | the damaged unit |
| **On Death** | +0 | +0 | a unit this spell damaged dies within the same round — or, on a Summon, the construct itself is destroyed | the tile it died on |
| **After Delay (1–3)** | −1 | +0 | N rounds after the primary takes effect (for traps: after being sprung) | the primary's target tile |

Requirements, enforced by the editor:
- **On Movement** needs something that persists — a Zone, Wall, Trap, Shield, Summon, or a primary that applies a status (the trigger then lasts as long as the status).
- **On Taking Damage** needs a Shield, a Summon, or a status-applying primary.
- **On Death** needs a primary that deals damage, or a Summon. Expiring is not dying.

**Aim.** A linked clause aims the way its primary aimed — from caster toward target. *Reactive* triggers (On Taking Damage, On Death) aim at their **cause**: the attacker or the killer — unless the cause is the caster, in which case they inherit the primary's aim (your own kill never turns a spell back on you). Personal Forms (Shield, Enchantment) in a linked clause always attach to the caster.

**Conditions** make a linked clause optional. A linked clause may carry one:

| Condition | Can Consume? |
|---|---|
| Target has *[status]* | ✓ |
| Target stands on *[terrain]* | ✓ |
| Anchor tile has *[terrain]* | ✓ |
| Target is *[enemy / ally / construct / Anchored / on higher ground]* | — |
| Target is below half health | — |
| Caster is Overflowing (Flux 7 or more) | — |

- A **conditional** linked clause costs **half** its mana, rounded up. You pay less for something that might not happen.
- A **Consuming** condition removes the status or terrain when the clause resolves and adds **+3 potency** to that clause. If something else removed it first, the clause fizzles and the log says so.
- Conditions look at the world **the instant the trigger happens**. For On Impact that instant is contact — before the hit's own damage and statuses land. "If the target is *already* Frozen" therefore means exactly that.

---

### 2.7 Inflections

| Inflection | Mana | Instab. | Effect |
|---|---|---|---|
| **Far** | +1 | +0 | +2 reach |
| **Wide** | +2 | +1 | +1 area radius, width or length |
| **Enduring** | +1 | +0 | +1 round duration |
| **Potent** | +2 | +2 | +3 potency |
| **Forceful** | +1 | +1 | +1 displacement; Gravity pulls instead of pushes |
| **Gentle** | −half | −1 | Potency 0: no damage or healing. Statuses, terrain and displacement still apply |
| **Selective** | +1 | +0 | Ignores you and your allies |
| **Imprint** | +1 | +1 | Leaves its Source's terrain on every tile it affects, for 2 rounds |
| **Efficient** | −2 *(min 1)* | +0 | +1 cooldown |
| **Swift** | +0 | +2 | −1 AP *(min 1)* |
| **Deliberate** | −2 | −1 | *Casting time:* resolves in the next Omen step, telegraphed to enemies, with +3 potency. Interrupted if you are displaced, Frozen or Shocked first — half the mana is refunded |
| **Sustained** | +0 | +1 | *Concentration:* the spell lasts while you maintain it (max 4 rounds) at 1 AP per turn. Breaks if you are Shocked, displaced, or take 8+ damage in one hit. Only one Sustained spell at a time |

---

### 2.8 Costs: the four brakes

Every cost is an **integer, added up**. The editor shows each chip's contribution on its own row. There are no multipliers in the cost model; a player can check any spell's price in their head.

```
AP          = primary Form AP, adjusted by Swift          (1–3)   linked clauses never cost AP
Mana        = Σ chip mana, conditional linked clauses halved
Instability = Σ chip instability + 1 per linked clause (+2 at depth 2)
Cooldown    = highest cooldown among its Forms, + Efficient, + Chain/Expand (+1 each)
```

Resources are paid **once, when cast**. A triggered clause never costs anything when it fires.

| Brake | Gates | Player baseline |
|---|---|---|
| **Action Points** | tempo: how much you do per turn | 3 per turn. **Stride** costs 1 AP and moves up to 3 tiles |
| **Mana** | throughput: how much you cast per encounter | 16 at encounter start, +4 each turn, capped at 16 |
| **Cooldown** | repetition of one spell | per spell |
| **Instability** | ambition: how *complex* a spell you can cast safely | see below |

#### Instability, Flux and Paradox

Casting adds a spell's instability to your **Flux**. Your **Composure** is 10. Flux falls by 5 at the end of each of your turns; **Steady** (1 AP) lowers it by 3 more.

**Repetition strain:** casting the *same* spell again in one encounter adds +1 instability per previous cast. The Canon resists being said twice. This one rule does more against one-spell builds than any amount of enemy tuning.

If a cast would raise Flux above Composure, it risks **Paradox**:

```
Paradox chance = 10% × (Flux after cast − Composure), max 80%
```

| Paradox outcome | Share | Result |
|---|---|---|
| **Fizzle** | 40% | Nothing is cast. Resources are spent. |
| **Misfire** | 30% | The target tile shifts 1 tile in a random direction |
| **Surge** | 20% | +50% potency; you take 3 damage |
| **Wild** | 10% | The Source becomes a random Source you have discovered |

**Paradox is the only random roll in combat.** It is shown on the cast button as an exact percentage with its outcome table, and it is the *only* thing in the preview drawn in the uncertain style. A simple spell never approaches it; a four-clause masterpiece may carry a 10–20% gamble even from a standing start. That gamble is the price of ambition, and the player always sees the price.

---

### 2.9 Effect resolution

Chained effects follow one fixed procedure, displayed in the combat log as numbered steps.

#### The six steps

Every clause resolves against all of its targets **simultaneously**, in six steps:

| Step | What happens |
|---|---|
| **1 · Strike** | Damage and healing. Combo bonuses check statuses *as they were before this clause.* |
| **2 · Afflict** | Statuses apply. Chill escalates to Frozen here. |
| **3 · Move** | Displacement, farthest-from-origin first, so a packed line moves together. Blocked tiles deal collision damage (2 per tile not travelled). A wall rising under a unit shoves it one tile aside; that nudge neither spends nor benefits from Staggered or Lifted. |
| **4 · Shape** | Terrain is created, then reacts with existing terrain, in reading order (top-left to bottom-right). |
| **5 · Settle** | Deaths and falls resolve. |
| **6 · Echo** | Triggered linked clauses and reactions (shields, traps, constructs) join the **Resolution Queue**. |

#### The Resolution Queue

Echoes never interrupt the clause that caused them. They wait in a first-in-first-out queue, in this order:

1. the causing spell's own linked clauses, in the order they are written;
2. other units' reactions — shields, traps, constructs — in the order those units were affected.

The queue drains one clause at a time, each running its own six steps. So a spell always finishes landing before anything it provoked happens, and the player can predict ordering just by reading the sentence top to bottom.

#### The Five Seals — why nothing loops forever

| Seal | Rule |
|---|---|
| **Pay once** | Triggered clauses cost nothing when they fire, so a loop never drains resources — but it never gains any either. |
| **One echo per target** | Each linked clause fires at most once per target per **Cause**. A Cause is one cast, or one enemy action, and every effect it leads to carries its Cause. |
| **Once a round** | On Movement and On Taking Damage fire at most once per anchor per round, whatever caused them. |
| **Generation limit** | Every queued clause carries a generation — the cast is 0, its echo 1, an echo of that 2. Generation 3 cannot echo. |
| **Tile once** | Each tile reacts to a given Cause at most once. Fire and water cannot ping-pong across a puddle. |

Together these guarantee termination: there are finitely many units, tiles and linked clauses, each (clause, target) pair fires at most once per Cause, and no chain exceeds three generations. As an engine guarantee the queue also refuses more than 64 entries per Cause, logging the truncation — but content is tuned so that should never be seen.

#### Guaranteed versus uncertain

Every preview element is drawn in one of three styles, with a persistent legend:

| Style | Meaning | Examples |
|---|---|---|
| **Solid** — *Certain* | Will happen exactly as shown if you cast now | damage numbers, area, statuses, terrain, displacement paths, collision damage |
| **Dotted** — *Conditional* | Depends on something that has not happened yet | a linked clause whose condition is not currently met; a trap that must be sprung; an After Delay effect whose target may move |
| **Wavy, amber** — *Uncertain* | Genuinely random | Paradox — the only one |

A fourth marker, a small **?** on a tile, means **Unrecorded**: a Lost Source's law is about to do something you have never witnessed. The outcome is still deterministic; you simply haven't learned the rule yet. Seeing it once — in combat or in the Testing Arena — records it in your Codex, and it is previewed normally forever after. Baseline reactions for the six Common Sources are always shown.

---

## 3. Tactical combat

### 3.1 The battlefield

- **Grid:** square, 10×10 to 12×12. Eight-way movement and targeting.
- **Elevation:** levels 0–3. Stride can climb or descend one level per tile. Attacking from higher ground ignores half cover and gains +1 reach.
- **Cover:** *Half cover* reduces damage crossing it by 2. *Full cover* blocks line of sight and projectiles entirely — go around it, over it, or bounce off it. Cover is directional: it protects only from the side it faces.
- **Line of sight:** blocked by full cover, walls, and air-layer effects that obscure (Smoke, Steam, Darkness).
- **Destructible objects:** crates, shelves, glass panes and pillars have integrity. Destroyed objects become rubble (half cover) or hazards (falling shelves deal 4 to units beneath).
- **Two terrain layers per tile:** one **ground** effect and one **air** effect. A new effect replaces an old one in the same layer unless a reaction occurs.

| Ground | Behavior |
|---|---|
| **Flames** | 3 damage + Burning on entry and at turn start. Spreads to adjacent flammable tiles each round. Extinguished flames become Smoke. |
| **Ice** | Slippery: a unit entering keeps moving 1 tile in the same direction. Displacement onto ice travels +1. Fire melts it to Puddle; Stone shatters it (2 damage to the occupant). |
| **Puddle** | Wet on entry and at turn start. Conducts Lightning across connected Puddles. |
| **Charged** | Shocked + 2 damage on entry. Lasts 1 round. |
| **Rubble** | Half cover. Entering rubble ends your Stride. |
| **Overgrowth** | Half cover, flammable. Heals allies standing in it by 2 at turn start. |
| **Blight** | +1 Rot at turn start. Erodes adjacent cover by 2 integrity per round. |
| **Consecrated** | Enemies standing in it are Exposed. Blocks Rot. Dispels Darkness. |
| **Well** | At round start, pulls units within 1 tile toward its centre (Lifted units 2 tiles). |
| **Stasis** | Durations, delayed effects and terrain timers inside do not tick. Projectiles entering it hang in place until it ends. |
| *Oil / Ink* | Natural. Flammable. |
| *Slag* | Natural, permanent Flames. |
| *Metal grate* | Natural. Conducts Lightning like a Puddle. |

| Air | Behavior |
|---|---|
| **Smoke** | Blocks line of sight. 2 rounds. |
| **Steam** | Blocks line of sight; Wet to occupants; Lightning shocks everyone inside. |
| **Miasma** | +1 Rot per turn. Explodes with Fire (6 Decay damage, radius 1). |
| **Darkness** | Blocks line of sight. Occupants are Shrouded. |
| **Gust** | Directional. At round start pushes units 1 tile and air effects 2 tiles along its heading. |

### 3.2 Environmental reactions

The whole chemistry of the game, on one page. Rows are what you cast; columns are what is already there.

| Cast ↓ / Terrain → | Puddle | Ice | Flames | Oil · Ink · Overgrowth | Steam / Smoke | Blight | Darkness |
|---|---|---|---|---|---|---|---|
| **Fire** | → Steam | → Puddle | — | → **Flames**, spreading | — | → **Miasma burst** | — |
| **Frost** | → **Ice**, occupants Frozen | — | → Smoke | — | Steam → Puddle | — | — |
| **Lightning** | **conducts** across the pool | — | — | Oil → Flames | Steam shocks occupants | — | — |
| **Stone** | — | **shatters** (2 damage) | — | — | — | — | — |
| **Wind** | — | — | spreads 1 tile downwind | — | **pushed 2 tiles** | Miasma pushed | pushed 2 tiles |
| **Water** | — | — | → Smoke | Ink diluted (inert) | — | — | — |
| **Life** | — | — | — | grows Overgrowth | — | → **Overgrowth** | — |
| **Decay** | — | — | — | Overgrowth → Blight | — | — | — |
| **Light** | — | **refracts** beams 90° | — | — | — | — | **dispelled** |
| **Shadow** | — | — | — | — | — | — | extends 1 tile |
| **Gravity** | pooled toward Well | — | — | — | collapses to Puddle *(Steam only)* | — | — |
| **Time** | frozen in Stasis | frozen in Stasis | stops spreading | — | frozen in place | stops eroding | — |

**Environmental reactions carry the Cause that set them off**, so a Miasma burst lit by your Ember Bolt counts as your damage for On Death. But terrain never echoes: reactions can't queue linked clauses of their own.

### 3.3 Turn structure

```
ROUND
 1. OMEN        Terrain upkeep (gusts, spreading flames, wells, blight)
                Delayed effects resolve — After Delay clauses and Deliberate
                casts — in the order they were created
                Enemies plan and reveal this round's intents, numbered
 2. YOUR TURN   Status ticks, then 3 AP of actions
 3. CONSTRUCTS  Your summons act automatically
 4. ENEMY TURN  Enemies execute their revealed intents in their numbered order
 5. ROUND END   Round counters advance. Each unit's status durations tick down
                at the end of its own turn, so a status lasts through the
                victim's next turn whoever applied it
```

#### Your actions

| Action | AP | Notes |
|---|---|---|
| **Stride** | 1 | Move up to 3 tiles. |
| **Cast** | 1–3 | By spell. |
| **Basic Strike** | 1 | Adjacent, 2 damage, or your Enchantment. |
| **Steady** | 1 | −3 Flux. |
| **Interact** | 1 | Kick a brazier, pull a lever, open a sluice, pick up a relic. |
| **Sustain** | 1 | Upkeep for a concentration spell (automatic reminder, never forgotten). |

A turn is at most three decisions. Constructs, reactions and enemy phases run without input and can be fast-forwarded. **Repeat last action** is one key.

### 3.4 Enemy intentions

Enemies decide a round ahead and show you exactly what they will do. Intents are numbered in execution order.

| Intent | Icon | Targets | How it resolves |
|---|---|---|---|
| **Strike** | red tiles + arrow | **a tile** | Hits whatever stands on that tile when it resolves. |
| **Lock-on** | chain link | **a unit** | Follows the unit wherever it goes. |
| **Channel** | hourglass | a tile or unit | Begins on its author's turn and lands on its next — a full round to interrupt it. |
| **Move** | footprints | a tile | Shows the destination. |
| **Support** | glyph icon | an ally | Buffs, summons, repairs. |
| **Objective** | clock | — | Advances a countdown, opens a gate. |

**Tile-targeted attacks stay aimed at their tile.** If you displace the attacker, it still fires at the same tile — along a new path from its new position. Push an archer one step sideways and its bolt may now pass through its own ally. That single rule turns enemy attacks into terrain you can redirect.

#### Interrupts

Every interrupt is a status or action with a readable, fixed effect on intent:

| You apply | Effect on the intent |
|---|---|
| **Frozen** | Cancelled. |
| **Slowed** | Delayed one round; gains Pent-Up (+2 potency). |
| **Shocked** | Movement part cancelled; channels broken. |
| **Rooted** | Movement part cancelled. |
| **Lifted** | Movement and channel cancelled; the attack still fires. |
| **Blinded** | Fizzles if its target is more than 2 tiles away. |
| **Displacement** | Movement part dropped; tile attacks fire from where it landed, along a new path; channels broken. |
| **Block line of sight** (wall, smoke, darkness) | Lock-ons break if the target is out of sight; Strikes still hit anything in their path. |
| **Shrouded** (on you) | Lock-ons from more than 2 tiles away lose you and fizzle. |
| **Kill it** | Cancelled. |

Interruption is never free: Slowed makes the hit harder, Frozen needs two Chill stacks, and every other interrupt costs a spell you could have used for damage.

### 3.5 Friendly fire, displacement, persistence and delay

These four rules are the bulk of the tactical texture, and they are deliberately uniform:

- **Friendly fire is universal.** Every effect hits every unit in its footprint — you, constructs, enemies' allies — unless it is **Selective**. The preview marks each friendly casualty in red.
- **Displacement is added up, then doubled, then adjusted.** A clause's push is its Form's push (or 1 for Wind, whichever is larger) plus Forceful, plus Staggered's +1; Lifted then doubles it; regional laws apply last.
- **Displacement always has consequences.** Collisions deal 2 per tile not travelled to *both* units. Ledges deal 2 per level dropped. Chasms remove non-Anchored enemies; Anchored enemies and the player cling to the edge, take 8, and drop anything they carry.
- **Persistent effects are board state.** Zones, walls, traps and terrain show a duration ring on the tile and are visible to enemies (except hidden traps).
- **Delayed triggers are public.** An After Delay clause or a Deliberate cast draws an hourglass on its tile. Enemies plan around it — which means a delayed effect is also a way to herd them.

### 3.6 Enemy design

#### Principles

1. **Resist, never immune.** A resistance halves one Source. The only hard exception is Anchored versus Lifted, and it is iconed.
2. **Two answers, from different families.** Every enemy has at least two counters that use unrelated Sources or verbs.
3. **Pressure a habit, not a build.** Enemies punish *how* you play — clustering, standing in water, concentrating in the open — rather than invalidating what you brought.
4. **Countermagic is small and visible.** An enemy that *Redacts* one of your glyphs disables that one glyph in all spells for your next 2 turns, telegraphs it a round ahead as a channel, and ends it if killed. The Bound Tome takes the Source of the spell you have cast most.
5. **Objectives, not just health bars.** Around half of encounters can be won without killing everything.

#### Intelligence tiers

| Tier | Behavior | Example |
|---|---|---|
| **Mindless** | Nearest target, shortest path, ignores terrain | Inklings — perfect chain-lightning fodder |
| **Cunning** | Avoids hazards, uses cover, exploits terrain against you (targets you when Wet, fires across oil) | Tide Acolytes |
| **Tactical** | All of the above, plus **Wariness** and focus on concentrating casters and constructs | Elites, Wardens |

#### Wariness

Tactical enemies read your **prepared** grimoire. Each spell exposes tags — *Chain, Area, Displacement, Conduction, Traps, Summons* — and wary enemies adapt: spreading beyond chain range, staying off Puddles, keeping away from ledges, probing tiles for traps.

Wariness is shown on the enemy's card — *"Wary of Leaping Storm Lance: keeps 4 tiles apart"* — so it reads as intelligence rather than cheating, and it rewards a varied grimoire: an enemy cannot be wary of everything at once. It changes *where they stand*, never *whether your spell works*.

#### AI

Enemies use the core's **utility AI**: every legal action — cast, move, move-then-cast, wait — is scored on normalized considerations (damage as a fraction of the target's remaining health, lethal opportunity, hazard exploitation, friendly-fire risk, and positional improvement), with Wariness adding avoidance terms. The same forecaster that draws your spell preview draws their intent, so what they show is what they believe will happen.

---

## 4. Run structure, procedural generation, progression and replayability

### 4.1 The expedition

An expedition crosses **three Folios** — regions where a fragment of the Canon still holds — and ends at a final Warden. Each Folio is a branching map of 11 layers: an entry, nine layers of choice (three to five nodes wide), and a Warden.

| Node | Weight | What it offers |
|---|---|---|
| **Skirmish** | 40 | Standard encounter. 1–2 glyphs, 8–12 Ink. |
| **Scriptorium** | 12 | Full rewrite, glyph fusion, rest (heal 30% of max HP). |
| **Discovery** | 15 | A lore event with choices; guarantees one new glyph or an Unrecorded law demonstration. |
| **Elite** | 10 | A harder fight with a rare glyph and 20 Ink. Never on layer 1. |
| **Experiment** | 10 | *Dangerous Experiment* — see below. |
| **Merchant** | 8 | Buy and sell glyphs and Tomes for Ink. In the slice: two common glyphs (12 Ink), one rare (25) and a healing draught (+8 HP, 10), each sold once; loose glyphs sell for 3. Never on layer 1. |
| **Sealed Cache** | 8 | Choose one of three glyphs, the first of them rare. |
| **Warden** | end | The Folio's boss. +1 grimoire slot, a Tome, 30 Ink. |

Map rules, checked on generation: edges never cross; along every path you are never more than 4 layers from the last Scriptorium (or the entry) to the next one (or the Warden) — 3 over the old seven layers made a third of every route a Scriptorium; no path has more than one Merchant; Elites never appear on layer 1 or back-to-back. A seed that breaks a rule is regenerated, so every seed still yields one map.

#### Dangerous Experiments

Fuse two glyphs of the same family into a **Mutant glyph** that combines both — a Frost-Lightning Source with both banes, a Bounce-Split Behavior — at +2 instability. The odds are printed: typically 60% success, 25% one input is destroyed, 15% you leave with a **Flux Scar** (+2 starting Flux in each encounter for the rest of the Folio). Experiments are where the game's most unusual spells come from, and where runs are gambled away.

#### Between encounters

- **Margin Note** after every fight: one free revision — add, remove or swap one glyph on one spell.
- **Full rewrite** only at a Scriptorium. This makes routes matter and keeps players from re-optimizing before every room.
- The **Testing Arena** is available at any time from the grimoire, free, with no consequences. Experimentation never costs anything; *committing* to a build does.

### 4.2 Scarcity

| Resource | Role | Scarce because |
|---|---|---|
| **Grimoire slots** | 4 → 5 → 6 prepared spells | you will always own more good spells than you can take |
| **Glyphs** | each can sit in only one spell | one Chain glyph, three spells that want it |
| **Satchel** | 12 loose glyphs | excess must be sold or dismantled into Ink (3 Ink a glyph) |
| **Ink** | currency: buy, fuse, transcribe | ~25 per Folio after typical spending |
| **Health** | persists across a Folio | healing is limited to Scriptoriums and your own Life spells |

Mana and Flux reset every encounter, so *within* a fight you are encouraged to use your full toolkit. Scarcity lives between fights.

### 4.3 Folios

Each Folio has its own terrain palette, enemy families, a **Regional Law** that nudges costs (never forbids anything), and a native glyph pool. A law's cost change applies once per spell that uses the named Source, however many of its clauses do, and appears as its own cost row; the Testing Arena has no law.

| Folio | Terrain | Enemies | Regional Law | Native glyphs |
|---|---|---|---|---|
| **The Drowned Archive** | Flooded reading rooms, metal stacks, ink slicks, sluice gates | Inklings, Tide Acolytes, Archivist Sentinels, Bound Tomes · *Warden:* the Drowned Lexicon | **Conductive Stacks** — metal shelves conduct Lightning. Water −1 mana, Fire +1. | Water, Lightning, Decay · Chain · On Death |
| **The Glass Observatory** | Glass panes, rotating orrery rings, pools of darkness | Shade Stalkers, Lens Turrets, the Gnomon Warden · *Warden:* the Stopped Hour | **Refraction** — beams bend off glass. Light and Shadow terrain lasts twice as long; Time −1 instability. | Light, Shadow, Time · Bounce · After Delay |
| **The Gravewell Foundry** | Chasms, chain bridges, conveyor belts, slag channels | Bellows Imps, Forge Wardens, Slag Colossus · *Warden:* the Anvil Saint | **Heavy Air** — displacement +1 tile (applied after all other modifiers), falls deal double. | Gravity, Stone, Fire · Orbit · On Taking Damage |
| *The Unwritten Margin* *(roadmap)* | Blank space | Errata — living contradictions | **Mutable** — a different law each encounter | Life, Wind, Frost · Return · On Movement |

#### The Drowned Lexicon

The Archive's Warden fights in the **Drowned Nave**, a room whose water rises on a clock: every other round, starting in round 2, the next row from the bottom floods, and only the raised dais in the corner stays dry. The Lexicon (36 HP, 3 AP) pushes you off high ground with *Undertow* (Wave of Water, Forceful) and fires *Index Beam* (Beam of Lightning), which conducts through every flooded row. Its countermagic is bigger than a Bound Tome's: it redacts **every Behavior at once** for your next two turns — but only when you have one to lose. A sluice lever on the dais drains the flooded rows, and a brazier sits beside an ink slick the tide has not reached yet. Two Inklings and a Tide Acolyte escort it.

### 4.4 Procedural generation

Encounters are **assembled, not generated from noise**. Hand-authored bones guarantee readable fights; seeded variation guarantees they don't repeat.

```
Encounter = Chamber template     hand-built 10×10–12×12 layout with sockets
          + Terrain sockets       filled from the Folio palette (hazards, cover, interactables)
          + Squad                 drawn from the Folio roster to a threat budget: 6 + 3 × layer (+8 for elites)
          + Objective             Rout · Survive · Protect · Extract · Disrupt · Capture
          + Law variant           minor twist on the Regional Law
          + Seed
```

Objectives in the slice are **Rout** (defeat every enemy), **Survive** (be standing when round 4 ends; the squad gets +4 threat) and **Protect** (a Reliquary ward must live while you rout the room; it shares your turn, so it burns and stands in terrain like you do).

Every generated encounter is validated before it can appear: all objectives reachable; the player's spawn has cover within one Stride; no enemy begins within 4 tiles; and at least **two interactable environmental features** are present, so the board is always a reagent.

**Capture** objectives deserve a note: lure a target into a Trap, Stasis or Frozen state and **Transcribe** it (1 AP, adjacent) to steal a glyph from its spell. Laws can literally be stolen.

### 4.5 Permanent progression

**No permanent statistical advantages.** No +HP, no +mana, no cheaper glyphs. Success depends on what you know and decide.

What does carry over:

| Unlock | Bought with | What it gives |
|---|---|---|
| **The Codex** | automatic | Recorded reactions (shown in previews forever after), enemy dossiers with intent patterns, glyph descriptions |
| **Disciplines** | Insight | Alternative starting kits: 3 spells and 3 loose glyphs around a theme — *Hearthwright* (Fire/Stone), *Tidebinder* (Water/Frost/Lightning), *Galewalker* (Wind/Stone displacement), *Lumen Scribe*, *Gravewright*, *Chronicler*. A kit's glyphs are known from the start: they enter the Codex but earn no Insight. In the slice, Hearthwright is free and Tidebinder costs 10 Insight. |
| **Starting draft** | Insight | Discovered glyphs can appear in the "choose 2 of 3" draft at run start |
| **Heresies** | defeating Wardens | Optional rule changes for challenge and variety: *Every spell must have a linked clause. Paradox has no cap. Enemies are all Tactical.* |

**Insight** comes from **discovery**, not victory: 1 per newly recorded reaction or glyph, 2 per new enemy, 5 per Warden defeated. A run that dies in the first Folio but witnesses three new laws still progresses.

### 4.6 Failure that teaches

When you die, the **Post-Mortem** page of the Codex shows:

- **The killing chain** — the exact resolution queue that killed you, step by step, replayable.
- **What you recorded** this run — new reactions, enemies and glyphs.
- **The dossier** of whatever killed you, now including the intent pattern you saw.
- **A marginal note** written in the Apostate's hand, pointing at the most relevant rule: *"The Sentinel's ray targets a tile, not you. Push it and it will fire through its own acolytes."*

### 4.7 Replayability

Replayability comes from **recombination**, not content volume:

- Twelve Sources × ten Forms × nine Behaviors × six Triggers produce far more meaningful spells than any hand-authored list, and the glyphs you find constrain which ones *this* run.
- Disciplines change how a run opens; Heresies change the rules.
- Wariness means the same enemies behave differently against a different grimoire.
- **Seeded daily expeditions** share a map and glyph drops across players.
- **Spell codes:** a spell is serializable grammar, so any spell can be shared as a short code and tried in anyone's Testing Arena.

---

## 5. World and presentation

### 5.1 The fiction is the rules

| Mechanic | In the world |
|---|---|
| Glyphs | Fragments of the Canon — broken clauses of the grammar of reality |
| Spell as sentence | The Concordance literally wrote magic; you are writing again |
| Instability and Paradox | The Canon resists sentences it never licensed; push too hard and your spell contradicts itself |
| Repetition strain | The Canon hardens against a sentence spoken twice |
| Lost Sources | Clauses the Concordance sealed away because they were too dangerous to say |
| The Codex | Your heretical notebook of observed laws |
| Ink | Distilled meaning, scraped from the ruins |
| Wardens | The Canon's enforcers — constructs still upholding laws that no longer exist |
| Redaction | Custodians striking a line through your glyph |
| Folios | Regions where one fragment of the Canon still holds |
| The Unwritten Margin | The blank space between Folios, where no law holds for long |

### 5.2 Visual language

The aesthetic is an **illuminated manuscript come to life**: the battlefield is drawn on vellum, units are woodcut silhouettes, spells are coloured inks bleeding across the page. It must stay readable before it stays pretty.

**Each glyph family owns one visual channel**, so a player can read any spell effect without a tooltip:

| Family | Visual channel | Example |
|---|---|---|
| **Source** | colour **and** pattern (never colour alone) | Fire: ember orange, flickering triangles · Frost: pale cyan, hexagonal crystals · Lightning: violet-white zigzags · Stone: ochre blocks · Wind: pale green flowing lines · Water: deep blue ripple rings · Life: green leaf veins · Decay: olive speckle · Light: gold rays · Shadow: indigo crosshatch · Gravity: magenta concentric rings · Time: bronze clock ticks |
| **Form** | silhouette | bolts are darts, beams are ruled lines, zones are inked circles, walls are raised strokes |
| **Behavior** | motion | bounce arcs, orbit rings, chain sparks between targets |
| **Trigger** | a small rune on the tile | lightning-bolt rune for Impact, hourglass for Delay |
| **Duration** | a segmented ring counting down | one segment per round |
| **Danger** | outline weight and red intent edges | thicker = more damage |

**Readability rules:**
- Units always draw above effects. Effects never cover a unit's health or status icons.
- Ground terrain fills at no more than 40% opacity with its pattern; air effects are a hatch over the upper half of the tile, so a smoky puddle still reads as both.
- **Tactical View** (a toggle: V or its button) strips all animation to flat icons, numbers and intent arrows. Not "hold Tab": Tab is how keyboard players move between controls.
- Reduced motion replaces particle effects with the same patterns, static.

### 5.3 Spell names and sigils

Names are generated from the components and can be renamed.

```
[Behavior epithet] [Source root] [Form noun] of [linked-clause motif]
```

| Family | Vocabulary |
|---|---|
| Source roots | Ember · Rime · Storm · Flint · Gale · Brine · Thorn · Blight · Dawn · Dusk · Anchor · Hour |
| Form nouns | Bolt · Lance · Breath · Surge · Rampart · Field · Snare · Aegis · Edge · Familiar |
| Behavior epithets | Ricocheting · Piercing · Splintering · Leaping · Circling · Seeking · Lingering · Swelling · Returning |
| Motifs | from the first linked clause: *of Splinters* (split), *of Retort* (reactive), *of the Long Fall* (displacement), *of Borrowed Hours* (time)… |

Each spell also gets a **sigil**: an outer ring shaped by its Form, an inner fill patterned by its Source, a notch per Behavior, and a small satellite rune per linked clause. Two spells that look alike on the grimoire page really are alike.

---

## 6. Ten example spells

All costs follow §2.8 exactly and can be re-derived from the tables. Player baseline for context: **3 AP, 16 mana (+4/turn), Composure 10.**

### Beginner

#### 1 · Ember Bolt
*Projectile of Fire*

> Hurl a mote of flame at a tile up to 6 away. The first unit struck takes 7 fire damage and begins Burning.

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 1 | 3 | 2 | 0 |

- **Use:** reliable opener and finisher. Ignites oil, ink and overgrowth at range — often the most damaging thing it does is set the room on fire.
- **Weaknesses:** stops at the first body, so allies and cover block it. Wet targets take half. Firing into a Puddle makes Steam that blocks *your* line of sight.

#### 2 · Brine Surge
*Wave of Water · Imprint*

> Send a 3-wide surge of water 4 tiles ahead, pushing everything 1 tile, soaking it, and leaving puddles behind.

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 2 | 5 | 3 | 1 |

- **Use:** the universal setup spell. Wets a group for Lightning, sets up instant freezes, extinguishes fires, and nudges enemies off ledges or into hazards.
- **Weaknesses:** zero damage. Costs two-thirds of your turn. The puddles conduct *enemy* Lightning back into you if you walk through them.

#### 3 · Flint Rampart
*Wall of Stone · Enduring*

> Raise a 3-tile stone wall up to 4 tiles away for 3 rounds. It blocks movement, sight and projectiles. Units where it rises are shoved aside and Staggered.

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 1 | 4 | 1 | 1 |

- **Use:** block a telegraphed beam or bolt; carve a chokepoint; create cover on an open map; split a squad.
- **Weaknesses:** blocks your sight too. Decay erodes it. It can wall you into a bad position just as easily.

### Intermediate

#### 4 · Leaping Storm Lance
*Beam of Lightning · Chain*

> Fire a 5-tile bolt of lightning through every unit in a line (7 damage, Shocked). From the last one struck, it leaps to up to two more within 3 tiles — 5 tiles through water or metal — for 5, then 3.

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 2 | 8 | 5 | 1 |

- **Use:** swarm clearing after Brine Surge (Wet targets take +2 on every link). Shocked cancels the movement half of every intent it touches.
- **Weaknesses:** the chain does not care whose side anyone is on — keep constructs and yourself 4+ tiles from the last target, or add Selective (+1 mana). Stone-shielded units ground it. Wary enemies spread out once they see it in your grimoire.

#### 5 · Flint Aegis of Retort
*Shield of Stone → On Taking Damage: Cone of Stone · Forceful*

> Ward yourself for 2 rounds (absorbs 8, anchors you). Melee attackers are Staggered. The first time each round you take damage, a cone of stone lashes back at the attacker: 5 damage, pushing 1 tile.

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 1 | 8 | 5 | 1 |

*Cost check: Shield 3/1 + Stone 0/0 · link: On Taking Damage 1/1 + Cone 3/1 + Stone 0/0 + Forceful 1/1 + link tax 0/1.*

- **Use:** walk into a melee pack. The ordering is the point: Shield bane Staggers the attacker in *their* Afflict step, so by the time your Retort cone resolves from the queue, the push travels 2 tiles and collision damage doubles.
- **Weaknesses:** does nothing if enemies don't hit you — Tactical enemies target your constructs instead. Ranged attackers beyond 3 tiles escape the cone. Shadow damage bypasses shields entirely.

#### 6 · Swelling Blight Field
*Zone of Decay · Expand · Sustained*

> Seed a 3×3 blight that grows a ring larger each round, to 7×7. Everything inside takes 1 damage and gains a stack of Rot each round, for as long as you concentrate (up to 4 rounds).

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 2, then 1/turn | 8 | 6 | 2 |

- **Use:** area denial for *Survive* and *Protect* objectives; hard counter to regenerating enemies (Rot blocks healing); herds enemies out of the field and into your traps and walls.
- **Weaknesses:** slow — the damage only matters after 3 rounds. Concentration makes you the priority target, and it breaks if you're Shocked, displaced or hit for 8. Fire turns your own blight into Miasma bursts, and those hurt you too.

#### 7 · Hour-Thief Edge
*Enchantment of Time → On Impact, if the target is Slowed (consume): Shield of Time*

> Your next 3 strikes deal 1 damage and Slow the target, delaying its intent by a round. Striking a target that is already Slowed steals its time instead: consume Slowed and gain a Shield of Time (absorbs 11) and +1 AP next turn.

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 1 (+1 per strike) | 7 | 9 | 1 |

*Cost check: Enchantment 2/0 + Time 2/3 · link: On Impact 0/1 + (Shield 3/1 + Time 2/3, halved for conditional → 3 mana) + link tax 0/1.*

- **Use:** tempo control on one dangerous elite. Delay its big channel while you deal with its escort, and bank AP for a huge next turn.
- **Weaknesses:** melee — you must stand next to the thing you're afraid of. **Pent-Up** means every delay makes the eventual hit 2 stronger. Time's instability means this plus almost anything else risks Paradox. It needs 4 AP to fully use, so it spans two turns.

### Advanced

#### 8 · Rime Shard of Splinters
*Projectile of Frost*
*→ On Impact: Zone of Frost · Gentle · Imprint*
*→ On Impact, if the target is Frozen (consume): Projectile of Frost · Split · Pierce*

> Hurl a shard of frost (6 damage, Chill). On impact, freeze a 3×3 patch of ground into ice. If the target was **already** Frozen: consume the Frozen and drive a piercing shard onward from it (9 damage, through up to 2 units) that splinters into three when it stops (4 damage each).

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 1 | 8 | **11** | 1 |

*Cost check: Projectile 2/1 + Frost 0/0 · link A: On Impact 0/1 + Zone 4/2 + Imprint 1/1 + Gentle (halve → 3, −1) + tax 0/1 → 3/4 · link B: On Impact 0/1 + (Projectile 2/1 + Split 2/2 + Pierce 2/1, halved → 3) + tax 0/1 → 3/6.*

- **Use:** a two-beat combo. Beat one: Brine Surge, then a frost hit — the Wet target freezes instantly (but was not Frozen *at impact*, so no splinters yet). Beat two: Rime Shard shatters it, and the splinters rake down the corridor behind. The ice patch makes every unit that walks through it slide an extra tile, which feeds your displacement spells.
- **Weaknesses:** instability 11 is over Composure **from a standing start** — this spell always carries at least a 10% Paradox, and it is drawn that way on the button. The ice is slippery for you as well. Splinters pierce through whatever is behind the target, allies included. Fire enemies melt the patch.
- **Teaching moment:** the editor's lint suggests *"Remove the ice clause: instability 7, no Paradox."* Ambition is a choice the player makes knowingly.

#### 9 · Anchor Snare of the Long Fall
*Trap of Gravity → After Delay 1: Wave of Wind · Forceful · Selective*

> Hide a gravity snare up to 3 tiles away. The first unit to step on it takes 6 damage and is Lifted. One round later, a gust erupts from the snare in the direction you cast it, hurling everything in a 3-wide front 2 tiles — **4** if Lifted — while sparing your allies.

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 1 | 9 | 7 | 1 |

*Cost check: Trap 2/1 + Gravity 2/2 · link: After Delay −1/0 + Wave 4/2 + Wind 0/0 + Forceful 1/1 + Selective 1/0 + tax 0/1.*

- **Use:** ring-outs. Place the snare on an enemy's telegraphed move destination — you can see exactly where they will step. A Lifted unit can't Stride away, so it's still floating when the delayed gust arrives and launches it 4 tiles: into walls for collision damage, off ledges, or into a chasm.
- **Weaknesses:** 9 mana for something that may never trigger. Anchored enemies can't be Lifted and move only 1 tile. The snare doesn't care who steps on it — your constructs will. The gust is aimed when cast, so if the fight moves, it fires at empty air. A Lifted enemy can still attack; it just can't move.

#### 10 · Thornlight Familiar
*Summon of Life · Home → On Death: Beam of Light · Bounce*

> Call a thorn construct (10 HP, 3 rounds) that stalks the nearest enemy each round and roots whatever it reaches, healing any ally beside it when nothing hostile is in reach. When it is destroyed, it releases a ricocheting beam of light at its killer (5 damage, Exposed).

| AP | Mana | Instab. | CD |
|---|---|---|---|
| 3 | 15 | 9 | 3 |

*Cost check: Summon 6/3 + Life 1/0 + Home 2/1 · link: On Death 0/0 + Beam 4/2 + Light 1/1 + Bounce 1/1 + tax 0/1.*

- **Use:** a forward anchor in chokepoints: Rooted enemies can't reach you. It draws Lock-on intents, and its death Exposes the killer for your next turn's follow-up (+2 on every hit).
- **Weaknesses:** your whole turn and nearly all your mana. Home drags it away from you, so it rarely heals you. If it survives its 3 rounds it simply fades — **expiring is not dying**, so no beam. The death beam is aimed at the killer and bounces with no regard for who else is in the line.

### Coverage

| | Spells |
|---|---|
| **Forms** — all 10 | Projectile (1, 8) · Wave (2, 9) · Wall (3) · Beam (4, 10) · Shield (5, 7) · Cone (5) · Zone (6, 8) · Enchantment (7) · Trap (9) · Summon (10) |
| **Sources** — 11 of 12 | all but Shadow, which features in Encounter 2 |
| **Triggers** | On Impact (7, 8, 9), On Taking Damage (5), On Death (10), After Delay (9); On Cast and On Movement feature in the encounters |
| **Costs** | AP, mana, cooldown, Paradox (8), concentration (6), multi-turn tempo (7, 9) |

---

## 7. Three example encounters

### Encounter 1 · The Reading Room Floods
**Drowned Archive · Skirmish · Objective: Rout · Law: Conductive Stacks**

```
    0 1 2 3 4 5 6 7 8 9 A B
 0  # # # # # # # # # # # #
 1  # ^ ^ ^ ^ L ^ ^ . . . #      ^  balcony, elevation 2     L  sluice lever
 2  # ^ ^ ^ ^ ^ ^ S . . . #      S  stairs                   =  metal shelf (full cover, conducts)
 3  # . = . = . . ~ ~ . . #      ~  flooded channel          %  ink slick (flammable)
 4  # . = . = . . ~ ~ . a #      B  brazier (Interact: tip into ink)
 5  # . . @ . . . ~ ~ . . #      @  you
 6  # . % % B . . ~ ~ . s #      s  Archivist Sentinel       a  Tide Acolyte
 7  # . % % . . . ~ ~ . . #      i  Inkling
 8  # . . i . i . ~ ~ a . #
 9  # # # # # # # # # # # #
```

**The threat.** The **Archivist Sentinel** (18 HP, warded front: half damage from the side it faces) fires a *Redaction Ray* — Beam of Stone, Potent, 9 damage — aimed at a *tile*. Two **Tide Acolytes** (12 HP, Cunning) Flood your tile from across the room, then wade in to cast Arc, a short Lightning cone, on Wet targets. Four **Inklings** (5 HP, Mindless, strike 2) rush you; each leaves an ink slick when it dies.

**Solutions**

| Approach | How it plays |
|---|---|
| **Conduction** | Retreat up the stairs to the dry balcony. Brine Surge the floor below to flood it, then Leaping Storm Lance down into the water: the charge runs through every puddle and metal shelf, shocking each body in the circuit (+2 if Wet), while the dry balcony keeps you out of it. *Teaches:* high ground keeps you out of your own circuit. |
| **Redirection** | The Ray targets a tile. Brine Surge the Sentinel one tile sideways and its beam re-paths from the new position — straight through its own Acolyte. *Teaches:* intents are terrain you can move. |
| **Denial** | Tip the brazier into the ink slick (Interact) and let the Inklings run into the fire. When they die they leave more ink, which catches too. Flint Rampart across the Ray's line soaks the beam. *Teaches:* the room is a weapon. |
| **Objective shortcut** | Pull the sluice lever (Interact on the balcony): the channel drains, the Acolytes lose their water, and their Arc has nothing to punish. *Teaches:* sometimes the answer isn't a spell. |

### Encounter 2 · The Orrery of Stopped Hours
**Glass Observatory · Elite · Objective: Disrupt — destroy 3 pylons before the countdown reaches 0 (6 rounds) · Law: Refraction**

```
    0 1 2 3 4 5 6 7 8 9 A B
 0  # # # # # # # # # # # #
 1  # . . . o o o o . . T #      o  orrery ring: rotates 1 tile clockwise each Omen
 2  # . | . o D D o . . . #      P  pylon (on the ring, 12 integrity)
 3  # . . . P D G D o . . #      G  Gnomon Warden (Anchored, elite)
 4  # . . . o D D D P . | #      D  pool of darkness
 5  # @ . . o o o o o . . #      |  glass pane (refracts beams 90°)
 6  # . . . . . | . . . . #      T  Lens Turret (fixed)
 7  # . . k . . . . . P . #      k  Shade Stalker (Shrouded)
 8  # . . . . . . . k . . #
 9  # # # # # # # # # # # #
```

**The threat.** The **Gnomon Warden** (30 HP, Anchored, Tactical) channels *Eclipse*: in 2 rounds, everything not standing in light takes 12. Two **Shade Stalkers** (10 HP) are Shrouded — they can't be targeted from more than 2 tiles — and Lock-on to whoever is concentrating. A **Lens Turret** fires a Light beam that bends off glass, Exposing you. The pylons ride the rotating ring, so the angles change every round.

**Solutions**

| Approach | How it plays |
|---|---|
| **Geometry** | Bounce a beam off the glass panes to hit pylons you can't see. The ring's rotation is public, so a Deliberate cast can be lined up for where a pylon *will be* in the next Omen. *Teaches:* reading the board a round ahead. |
| **Stall the Eclipse** | Hour-Thief Edge on the Warden delays Eclipse a round — Pent-Up makes it hit for 14, but you've bought the time to take out two pylons. Or drop a **Zone of Time** on the orrery's central gear: Stasis stops the ring turning, freezing the pylons in a position you've lined up. *Teaches:* delay has a price, and time is terrain. |
| **Light the room** | Light **Imprint** (Consecrated) dispels the darkness pools and Shroud together — Stalkers become targetable, and anyone standing in light is safe from Eclipse. A **Shield of Shadow** on yourself flips the table: Shrouded, the Stalkers' Lock-ons can't find you from range. *Teaches:* Light and Shadow as opposites, both useful. |
| **Ride the ring** | Place a Trap on the ring. It rotates with the tiles and carries itself into the Stalkers' path on the next Omen. An **On Movement** clause — *Zone of Frost; on movement, if on Ice: Chill* — punishes the Stalkers for circling you. *Teaches:* moving terrain moves your spells too. |

### Encounter 3 · The Crucible Bridge
**Gravewell Foundry · Warden approach · Objective: Extract — carry the Lodestone to the exit within 7 rounds · Law: Heavy Air**

```
    0 1 2 3 4 5 6 7 8 9 A B
 0  # # # # # # # # # # # #
 1  # @ . . > > > > . . E #      @  you, beside the Lodestone      E  exit
 2  # . . . . . . . . . . #      >  conveyor (moves units 1 tile east per round)
 3  # . f . = = = = = . f #      =  chain bridge over the chasm    X  chasm
 4  # X X X = = = = = X X #      f  Forge Warden (Stone shield)
 5  # X X X = = C C = X X #      C  Slag Colossus (2×2, Anchored)
 6  # X X X = = C C = X X #      ≈  slag channel (permanent Flames)
 7  # . . ≈ ≈ ≈ . . . . . #      b  Bellows Imp (flying)
 8  # . b . . . . . b . . #
 9  # # # # # # # # # # # #
```

**The threat.** Carrying the **Lodestone** costs 1 tile per Stride and prevents Beam casts. The **Slag Colossus** (36 HP, Anchored, Reckless — it ignores friendly fire) channels *Molten Sweep*, a cone across the bridge. Two **Forge Wardens** (16 HP, Stone shields) hold the bridge ends. Two **Bellows Imps** (8 HP, flying) blow gusts that push you toward the chasm — and under Heavy Air every push travels a tile further.

**Solutions**

| Approach | How it plays |
|---|---|
| **Ring-out** | Anchor Snare of the Long Fall on a Forge Warden's telegraphed move tile. Next Omen, the Lifted Warden is hurled 4 tiles — 5 under Heavy Air — off the bridge. *Teaches:* regional laws are opportunities, not only penalties. |
| **Walk through it** | Ignore the fight. Flint Rampart on the windward side blocks the Imps' gusts. Stand on the conveyor to gain a free tile each round and Flint Aegis of Retort your way past the Wardens: every hit they land Staggers them and the retort shoves them toward the drop. *Teaches:* objectives can be won without killing. |
| **Build a second road** | Brine Surge the slag channel along row 7 — the Flames become Smoke, and a follow-up frost hit freezes the wet ground to Ice. You now have a southern route that skips the bridge, and the Smoke blocks the Colossus's sight of you. The Ice is slippery, and Heavy Air makes the slide longer. *Teaches:* combine two simple spells into terrain. |
| **Turn the Colossus** | Its Sweep is tile-targeted and it doesn't care who's in the cone. Summon Thornlight Familiar onto the bridge *before* enemies plan: the Colossus aims at the construct, and the Forge Warden standing beside it is in the cone. When the Familiar dies, its beam Exposes the Colossus. *Teaches:* bait, and read enemy traits. |

---

## 8. The Scriptorium — spell editor and onboarding

### 8.1 Layout

```
┌──────────────────┬──────────────────────────────────────────────┬──────────────────────────┐
│  GLYPH SATCHEL   │  INCANTATION                                 │  FOLIO (preview)         │
│                  │                                              │                          │
│  [Source][Form]  │  ① [ Projectile ] of [ Frost ]               │  ✦ Rime Shard of         │
│  [Behav][Trig]   │     behaviors  [ — ][ — ]                    │    Splinters     (rename)│
│  [Inflection]    │     inflections [ — ][ — ][ — ]              │  (sigil)                 │
│                  │                                              │                          │
│  ▢ Frost   0/0   │  ↳ On Impact ─────────────────────────────── │  "Hurl a shard of frost… │
│  ▢ Split  +2/+2  │     [ Zone ] of [ Frost ]  Gentle · Imprint  │   If the target was      │
│  ▢ Pierce +2/+1  │                                              │   already Frozen…"       │
│  ▢ Chain  +3/+2  │  ↳ On Impact  if [Frozen] (consume) ──────── │                          │
│   (greyed: Orbit │     [ Projectile ] of [ Frost ]              │  AP ●○○  Mana 8          │
│    — needs a     │     Split · Pierce                           │  Instab ████████████ 11  │
│    persistent    │                                              │  Paradox 10% (amber)     │
│    form)         │  [+ linked clause]        [ Flow view ⇄ ]    │  cost rows ▾             │
│                  │                                              │  lint ⚠ can hit allies   │
├──────────────────┴──────────────────────────────────────────────┴──────────────────────────┤
│  GRIMOIRE  [ 1 ][ 2 ][ 3 ][ 4 ]            TESTING ARENA ▸  presets: Cluster · Wet line ·  │
│                                                               Frozen target · Ledge · Shield│
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Glyph Satchel (left).** Owned glyphs in five tabs. Each chip shows its icon, name and cost pips. A **"Fits here"** filter shows only glyphs legal for the selected slot. Illegal glyphs are greyed with their reason on hover.

**Incantation (centre).** The spell as sentence rows: the primary clause, then linked clauses indented below it. Drag glyphs from the satchel into slots, drag them out to remove, drag linked clauses to reorder — and **reorder changes resolution order**, which the Folio immediately reflects. Every interaction has a keyboard path: select a chip, then press a slot's number.

**Flow View** is an alternative presentation of the same spell as a node graph, showing generations and anchors. It unlocks later and is aimed at experienced players; the sentence rows remain the default.

**Folio (right).**
- Generated name, sigil, and rename.
- **Readable description**, regenerated on every change.
- **Cost panel:** AP pips, mana, an instability bar against Composure with the Paradox chance at 0 Flux and at your average Flux, cooldown, and casting-time and concentration badges.
- **Cost rows:** one row per chip, additive — the whole price is auditable.
- **Lint:** *errors* (illegal, with reason) and *warnings* — "can hit you", "this condition can never be true when cast alone", "Selective would protect your constructs for +1 mana", "removing the ice clause drops Paradox to 0%".

**Live cost diff.** While dragging a chip over a slot, the Folio shows what would change before you drop it: *"+2 mana, +2 instability, Paradox 0% → 10%"*.

### 8.2 Starter templates

A template is a spell with **placeholder slots**: glyph kinds are specified, specific glyphs are not. Choosing *Bolt* fills `[Projectile] of [ ? Source ]`, and the satchel highlights every Source you own.

| Template | Skeleton | Teaches |
|---|---|---|
| Bolt | Projectile of ? | Sources |
| Barrier | Wall of ? · Enduring | defensive Forms, duration |
| Snare | Trap of ? | placement, intents |
| Shove | Wave of ? · Forceful | displacement |
| Setup & Payoff | Projectile of ? → On Impact, if target is ? (consume): ? | linked clauses and conditions |

### 8.3 Testing Arena

A free, consequence-free sandbox reachable from the editor at any time.

- **Presets:** *Cluster* (five dummies), *Wet line* (dummies in a flooded row), *Frozen target*, *Ledge* (elevation 2 over a chasm), *Shield bearer*, and *Mirror* (a dummy that casts your spell back at you).
- **Step-through resolution:** play a cast one step at a time, with the six steps and the Resolution Queue highlighted, generations numbered.
- **Unlimited resources** and a Flux slider, so you can see a spell's Paradox curve.
- **Records to the Codex:** reactions witnessed in the arena are recorded exactly as if seen in combat. Testing *is* discovery.

### 8.4 Onboarding by progressive disclosure

The first expedition *is* the tutorial. Complexity is introduced by **which slots exist**, not by text boxes.

| Moment | Newly visible | Scripted lesson |
|---|---|---|
| **Encounter 1** | Source and Form slots only | You hold Ember Bolt and find a Water glyph. Swap the Source and your bolt becomes a puddle-maker. The fight has fire you need to put out. |
| **Encounter 2** | Behavior sockets | A Bounce glyph drops. The only way to hit the enemy behind cover is off the wall. |
| **First Scriptorium** | Inflections, cost rows, lint | Rebuild your bolt with Far and Selective; lint explains the trade-offs. |
| **Encounter 3** | Linked clauses (On Impact), Testing Arena prompt | "Try it on the dummies first." |
| **After the first Warden** | Conditions, Consume, Flow View | Your first *if-then* spell. |
| **Ongoing** | Remaining Triggers and Lost Sources | Unlocked by finding them — complexity grows with your glyph pool, not with a menu. |

**Editor modes.** *Apprentice* (default on a first profile) hides slots until they're introduced. From the second run, **Show full grammar** reveals everything at once, and returning players skip the tutorial chambers.

**As built in the slice.**
- The first expedition's kit is Hearthwright's spells written with Source and Form only, plus a single loose Water glyph, and it opens on a free Margin Note that asks for the Fire-to-Water swap.
- The first three fights are scripted, whatever the map says:
  - *The Smouldering Carrel*: burning ink creeps toward a Reliquary, and a Water bolt makes a firebreak. It pays out Bounce.
  - *Behind the Stacks*: no straight throw from where you start reaches the Bound Tome, but a Bounce bolt off the wall does, and walking out or breaking the shelves also work. It pays out Far and Selective.
  - *The Sluice Gallery*: Tide Acolytes and the sluice lever. It pays out On Impact and Zone.
- Slots are revealed as follows:
  - Finding a glyph reveals its family.
  - The first Scriptorium opens Inflections, the full cost rows and the lint.
  - The third fight opens linked clauses and the Testing Arena.
  - The first Warden opens conditions.
- A slot that already holds a glyph always shows, whatever is hidden.
- A linked clause needs more glyphs than a Margin Note can change, so its lesson says to build and test it now and keep it at the next Scriptorium.
- Flow View is not in the slice.

**In-context help.** Every keyword in a description is hoverable and links to its Codex entry. Failures generate hints: *"Your Leaping Storm Lance leapt into you. Selective prevents this."* In the slice, keywords (statuses and terrain) open their definition in place. Hints are read from what each action's events show: hitting yourself or an ally, a Paradox, a cast that touched nothing, fire on a Wet target, starting a turn on hostile ground, and being redacted. The cast preview also lists what a spell will do to the ground.

---

## 9. Prototype and roadmap

### 9.1 Vertical Slice 0 — the prototype

**The claim to prove:** *a small, readable spell grammar produces creative tactical play that players can predict and enjoy authoring.*

Everything in the slice exists to test that claim, and nothing else.

| Area | In the slice | Deferred |
|---|---|---|
| **Sources** | Fire, Frost, Lightning, Stone, Wind, Water | the six Lost Sources |
| **Forms** | Projectile, Beam, Cone, Wave, Wall, Zone, Trap | Shield, Enchantment, Summon |
| **Behaviors** | Bounce, Pierce, Split, Chain, Linger, Home | Orbit, Expand, Return |
| **Triggers** | On Impact, After Delay, On Death | On Cast, On Movement, On Taking Damage |
| **Inflections** | Far, Wide, Enduring, Potent, Gentle, Selective, Imprint, Forceful, Efficient | Swift, Deliberate, Sustained |
| **Conditions** | status / terrain, with Consume | the rest |
| **Grammar limits** | 2 linked clauses, depth 1 | depth 2 |
| **Costs** | AP, mana, cooldown, instability & Paradox, repetition strain | casting time, concentration |
| **Resolution** | full six steps, Resolution Queue, all Five Seals | — |
| **Editor** | sentence rows, drag-and-drop + keyboard, live costs and diff, generated description and name, lint, 5 templates | Flow View, sigils |
| **Testing Arena** | 3 presets, step-through resolution | Mirror preset |
| **Combat** | 10×10, elevation 0–2, directional cover, line of sight, destructibles, ground + air terrain, reactions for the six Sources, numbered intents with tile vs lock-on, redirection, interrupts, friendly fire, collisions and ledges | chasms, conveyors, rotating terrain |
| **Enemies** | Drowned Archive: Inkling, Tide Acolyte, Archivist Sentinel, Bound Tome, and the Drowned Lexicon Warden | Wariness |
| **Run** | one Folio, 11 layers; Skirmish, Elite, Discovery, Scriptorium, Merchant, Sealed Cache, Warden; 6 chamber templates; Margin Notes; a style bounty in Ink for multi-kills, terrain reactions and untouched wins | Experiment, Capture |
| **Progression** | glyph drops, 4 grimoire slots, Codex (reactions and enemies), Insight, 1 extra Discipline | Heresies, dailies, spell codes |
| **Presentation** | clean 2D board, Source colour and pattern language, intent overlay, readable resolution log, Tactical View | illustrated art, animation, audio |

Five of the ten example spells — Ember Bolt, Brine Surge, Flint Rampart, Leaping Storm Lance and Rime Shard of Splinters — are fully castable in the slice. The cost calculator, description generator and editor know all 48 glyphs from day one, so the other five can be *built and priced* in the editor; glyphs whose simulation is deferred are shown as sealed.

**Playtest success measures:**

| Question | Measure | Target |
|---|---|---|
| Do players author? | % who build a non-template spell by the third encounter | ≥ 70% |
| Is there more than one answer? | distinct spells used across winning runs | no single spell in > 40% of wins |
| Is it predictable? | "Did the spell do what you expected?" asked after casts | ≥ 80% yes on previewed effects |
| Are turns brisk? | median player-turn duration | < 45 s |
| Is failure useful? | "Did you learn something you'll use next run?" after death | ≥ 70% yes |

### 9.2 Expansion roadmap

| Priority | Theme | Contents | Why this order |
|---|---|---|---|
| **P1** | Depth of the grammar | The remaining Forms, Behaviors, Triggers and Inflections; depth-2 linking; casting time and concentration; Flow View and sigils; Wariness | Depth is the product. Everything after this is breadth. |
| **P2** | Second Folio | Glass Observatory; Light, Shadow and Time; rotating terrain; Merchants and Dangerous Experiments; Capture and Transcription | Proves Folios feel distinct and that Lost Sources and the Unrecorded mechanic work. |
| **P3** | Balance tooling | **Dominance Finder**: a headless fuzzer on the deterministic core that generates random legal spells, plays them through chamber templates with scripted agents, and flags outliers; balance telemetry | The combinatorial space is too large to balance by hand, and the core is already deterministic and seedable. |
| **P4** | Third Folio and meta | Gravewell Foundry; Gravity, Life, Decay; chasms and conveyors; Tomes; Heresies; all six Disciplines | Completes a full expedition. |
| **P5** | Replayability and community | Seeded daily expeditions, shareable spell codes, the Unwritten Margin finale, spell challenge boards | Leverages serializable spells and deterministic runs. |
| **P6** | Presentation and reach | Illustrated art pass, audio (each Source with its own sound family), controller and handheld support, accessibility review, localization | Generated descriptions need per-language grammar templates — flagged early as a risk. |

### 9.3 Risks

| Risk | Mitigation |
|---|---|
| **A dominant combination** trivializes encounters | Instability and repetition strain gate spam; glyph scarcity; Wariness; objectives beyond damage; the P3 Dominance Finder |
| **Editor overwhelms newcomers** | Progressive disclosure, templates, lint, the Arena, Apprentice mode |
| **Chains become unreadable** | The six steps, the FIFO queue, generations shown in the log, step-through replay, Tactical View |
| **Turns drag** | 3 AP, Stride movement, automatic constructs and reactions, fast-forward, repeat-last-action |
| **AI search cost** with move-then-cast | Sampled movement candidates and footprint forecasts in the core; budget per enemy |
| **Localizing generated sentences** | Grammar-driven description engine with per-language templates, prototyped in P1 before content scales |
