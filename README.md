# Palimpsest

A turn-based tactical roguelike about rewriting the laws of magic. Spells are sentences written in a small grammar — **Source, Form, Behavior, Trigger, Inflection** — and every spell reads back as a plain description generated from exactly what it will do.

- **[GAME_DESIGN.md](GAME_DESIGN.md)** — the full game design.
- **[implementation_plan.md](implementation_plan.md)** / **[task.md](task.md)** — how Vertical Slice 0 is being built, and where it stands.
- **[ARCHITECTURE.md](ARCHITECTURE.md)** — architecture of the original simulation core (v1), which is being retired module by module.

## Layout

```
src/grammar/     the spell language: 48-glyph catalog, validation, additive pricing,
                 generated descriptions and names, lint, the ten design spells
src/tactics/     plain-data battle state: board, statuses, two-layer terrain chemistry
src/resolution/  the resolver: six steps, Resolution Queue, Five Seals, casting, Paradox, rounds
src/encounter/   tactical combat: enemy intents and AI, interrupts, the Drowned Archive roster, Encounter 1, the tide
src/expedition/  the run: Folio map, chambers and squads, objectives, loot, Codex and Insight, Post-Mortem, saves
src/api/         the only surface the web client uses: editor model, cast preview, Testing Arena, encounters, expeditions
web/             React client, built with Vite — title screen, expedition, battle view, the Scriptorium editor and Testing Arena
tests/v2/        engine tests for the above
src/(everything else), tests/*.test.ts   v1 core, retiring after the M2 checkpoint
```

## Running

Engine tests (both engines) and typecheck, from the repository root:

```bash
npm test
```

```bash
npm run typecheck
```

The Scriptorium, from `web/`:

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:3100. Web component tests:

```bash
npm test
```

## Deploying

Pushing to `master` on GitHub runs `.github/workflows/deploy.yml`: it typechecks, tests and builds the game, then publishes `web/dist` to GitHub Pages. The repository's Pages source must be set to GitHub Actions. The build uses relative addresses, so it runs from any folder without configuration.

## Scope today

Vertical Slice 0 simulates the six Common Sources; Projectile, Beam, Cone, Wave, Wall, Zone and Trap; Bounce, Pierce, Split, Chain, Home and Linger; On Impact, After Delay and On Death. Every other glyph in the design can already be placed and priced in the editor, and is shown as *sealed* rather than faked.
