import type { BattleState, Coord, Fixture, Intent, UnitForecast } from '@engine/api';

/**
 * Everything the board shows, as plain data: the battle plus what the screen
 * lays over it. Building a scene is pure, so the renderer draws exactly what
 * this says and tests can check it without a canvas.
 */

/**
 * - `certain` / `conditional`: a spell preview (solid / dashed lapis)
 * - `reach`: where the current action can go
 * - `danger`: an enemy intent will land here
 */
export type HighlightTone = 'certain' | 'conditional' | 'reach' | 'danger';

export interface Highlight {
  readonly at: Coord;
  readonly tone: HighlightTone;
}

export interface SceneTile {
  readonly x: number;
  readonly y: number;
  readonly kind: 'floor' | 'wall' | 'crate' | 'shelf' | 'chasm' | 'fixture';
  readonly elevation: number;
  readonly ground: string | null;
  /** Rounds left on a timed ground effect; `null` for permanent ground. */
  readonly groundTurns: number | null;
  readonly air: string | null;
  readonly structure: { readonly source: string; readonly turns: number } | null;
  readonly fixture: { readonly kind: Fixture['kind']; readonly used: boolean } | null;
}

export interface SceneUnit {
  readonly id: number;
  readonly name: string;
  readonly glyph: string;
  readonly team: 'player' | 'hostile' | 'neutral';
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly statuses: readonly string[];
  readonly facing: { readonly dx: number; readonly dy: number } | null;
}

export interface SceneIntent {
  readonly unit: number;
  readonly order: number;
  readonly from: Coord;
  readonly moveTo: Coord | null;
  readonly affected: readonly Coord[];
  readonly damage: number;
  readonly mark: 'lock_on' | 'channel' | 'channel_landing' | null;
}

export interface ScenePersistent {
  readonly kind: 'zone' | 'trap';
  readonly tiles: readonly Coord[];
  readonly turns: number;
}

export interface Scene {
  readonly width: number;
  readonly height: number;
  readonly tiles: readonly SceneTile[];
  readonly units: readonly SceneUnit[];
  readonly persistents: readonly ScenePersistent[];
  readonly highlights: readonly Highlight[];
  readonly forecasts: readonly Pick<UnitForecast, 'unit' | 'damage' | 'friendly'>[];
  readonly intents: readonly SceneIntent[];
  readonly path: readonly Coord[] | null;
  readonly cursor: Coord;
  /** Flat icons, numbers and intent arrows; no vellum or animation. Terrain keeps its patterns: they carry meaning. */
  readonly tactical: boolean;
}

export interface Overlays {
  readonly cursor: Coord;
  readonly highlights?: readonly Highlight[];
  readonly forecasts?: readonly UnitForecast[];
  readonly intents?: readonly Intent[];
  readonly fixtures?: readonly Fixture[];
  readonly path?: readonly Coord[] | null;
  readonly tactical?: boolean;
}

export function buildScene(battle: BattleState, overlays: Overlays): Scene {
  const { board } = battle;
  const fixtureAt = new Map((overlays.fixtures ?? []).map((f) => [`${f.x},${f.y}`, f]));
  const tiles: SceneTile[] = board.tiles.map((tile, i) => {
    const x = i % board.width;
    const y = Math.floor(i / board.width);
    const fixture = fixtureAt.get(`${x},${y}`);
    return {
      x,
      y,
      kind: tile.kind,
      elevation: tile.elevation,
      ground: tile.ground?.kind ?? null,
      groundTurns: tile.ground?.remaining ?? null,
      air: tile.air?.kind ?? null,
      structure: tile.structure ? { source: tile.structure.source, turns: tile.structure.remaining } : null,
      fixture: fixture ? { kind: fixture.kind, used: fixture.used } : null,
    };
  });

  const units: SceneUnit[] = battle.units
    .filter((u) => u.alive)
    .map((u) => ({
      id: u.id,
      name: u.name,
      glyph: u.glyph,
      team: u.team,
      x: u.x,
      y: u.y,
      hp: u.hp,
      maxHp: u.maxHp,
      statuses: Object.keys(u.statuses),
      facing: u.facing,
    }));

  const persistents: ScenePersistent[] = battle.persistents.flatMap((p): ScenePersistent[] => {
    if (p.kind === 'zone') return [{ kind: 'zone', tiles: p.tiles, turns: p.remaining }];
    if (p.kind === 'trap') return [{ kind: 'trap', tiles: [{ x: p.x, y: p.y }], turns: p.remaining }];
    return [];
  });

  const intents: SceneIntent[] = (overlays.intents ?? []).flatMap((intent) => {
    const unit = battle.units.find((u) => u.id === intent.unit);
    if (!unit?.alive) return [];
    const channelled = intent.kind === 'channel' || intent.kind === 'redact';
    return [
      {
        unit: intent.unit,
        order: intent.order,
        from: { x: unit.x, y: unit.y },
        moveTo: intent.moveTo,
        affected: intent.affected,
        damage: intent.estimatedDamage,
        mark: channelled ? (intent.channelStarted ? 'channel_landing' : 'channel') : intent.kind === 'lock_on' ? 'lock_on' : null,
      },
    ];
  });

  return {
    width: board.width,
    height: board.height,
    tiles,
    units,
    persistents,
    highlights: overlays.highlights ?? [],
    forecasts: (overlays.forecasts ?? []).map((f) => ({ unit: f.unit, damage: f.damage, friendly: f.friendly })),
    intents,
    path: overlays.path ?? null,
    cursor: overlays.cursor,
    tactical: overlays.tactical ?? false,
  };
}

/** How much damage the intents aim at each tile — the weight of the danger outline. */
export function dangerByTile(scene: Scene): Map<string, number> {
  const out = new Map<string, number>();
  for (const intent of scene.intents) {
    for (const at of intent.affected) out.set(`${at.x},${at.y}`, (out.get(`${at.x},${at.y}`) ?? 0) + intent.damage);
  }
  return out;
}
