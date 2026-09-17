import type { EntityId } from '../core/ids';
import type { Team } from '../entities/components';
import { entitiesOnTeam } from '../entities/queries';
import type { SimContext } from '../sim/context';
import { ventHeat } from '../execution/entropy';
import { installProximityTriggers, tickPendingEffects } from '../execution/pending';
import { propagateSurfaces } from '../execution/surfaceSystem';
import { isIncapacitated, runTurnEndStatuses, runTurnStartStatuses } from '../status/apply';
import { executeTelegraph, publishTelegraph } from '../ai/telegraph';

export interface BattleOptions {
  readonly manaRegenPerRound?: number;
  readonly maxRounds?: number;
}

export type BattleOutcome = Team | 'draw' | null;

/**
 * Turn scheduler.
 *
 * Round shape:
 *   round start  -> surfaces propagate, pending effects fire, resources refresh
 *   player phase -> the caller spends AP through `combat/actions`
 *   enemy phase  -> each hostile executes its published telegraph, then
 *                   publishes a new one for next round
 *   round end    -> statuses tick down, heat vents
 *
 * Enemies therefore never act on the round they decide. Round 1 is always
 * telegraph-only, which gives the player a free opening move and makes the
 * first exchange readable.
 */
export class Battle {
  private readonly manaRegen: number;
  private readonly maxRounds: number;
  private detachTriggers: (() => void) | null = null;
  private finished: BattleOutcome = null;

  constructor(
    readonly ctx: SimContext,
    options: BattleOptions = {},
  ) {
    this.manaRegen = options.manaRegenPerRound ?? 8;
    this.maxRounds = options.maxRounds ?? 30;
  }

  get round(): number {
    return this.ctx.round;
  }

  get outcome(): BattleOutcome {
    return this.finished;
  }

  start(): void {
    this.detachTriggers = installProximityTriggers(this.ctx);
    this.ctx.round = 1;
    this.beginRound();
  }

  /** Release the event subscriptions this battle installed. */
  dispose(): void {
    this.detachTriggers?.();
    this.detachTriggers = null;
  }

  private beginRound(): void {
    const { ctx } = this;
    ctx.emit({ kind: 'round.start', round: ctx.round });

    propagateSurfaces(ctx);
    tickPendingEffects(ctx);

    for (const entity of ctx.world.livingEntities()) {
      const resources = ctx.world.resources.get(entity);
      if (!resources) continue;
      resources.ap = resources.apMax;
      resources.mana = Math.min(resources.manaMax, resources.mana + this.manaRegen);

      const caster = ctx.world.casters.get(entity);
      if (!caster) continue;
      for (const [spell, remaining] of caster.cooldowns) {
        if (remaining <= 1) caster.cooldowns.delete(spell);
        else caster.cooldowns.set(spell, remaining - 1);
      }
    }

    for (const entity of this.playerUnits()) this.beginTurn(entity);
  }

  private beginTurn(entity: EntityId): void {
    this.ctx.emit({ kind: 'turn.start', entity, round: this.ctx.round });
    runTurnStartStatuses(this.ctx, entity);
  }

  private endTurn(entity: EntityId): void {
    if (this.ctx.world.isAlive(entity)) {
      runTurnEndStatuses(this.ctx, entity);
      ventHeat(this.ctx, entity);
    }
    this.ctx.emit({ kind: 'turn.end', entity, round: this.ctx.round });
  }

  playerUnits(): EntityId[] {
    return entitiesOnTeam(this.ctx.world, 'player');
  }

  hostileUnits(): EntityId[] {
    return entitiesOnTeam(this.ctx.world, 'hostile');
  }

  /**
   * Close the player phase and run the rest of the round.
   * Returns the outcome if the battle ended, otherwise `null`.
   */
  endPlayerPhase(): BattleOutcome {
    if (this.finished) return this.finished;

    for (const entity of this.playerUnits()) this.endTurn(entity);

    const decided = this.checkOutcome();
    if (decided) return this.finish(decided);

    this.runEnemyPhase();

    const afterEnemies = this.checkOutcome();
    if (afterEnemies) return this.finish(afterEnemies);

    this.ctx.emit({ kind: 'round.end', round: this.ctx.round });

    if (this.ctx.round >= this.maxRounds) return this.finish('draw');

    this.ctx.round += 1;
    this.beginRound();

    const afterUpkeep = this.checkOutcome();
    return afterUpkeep ? this.finish(afterUpkeep) : null;
  }

  private runEnemyPhase(): void {
    // Sorted by id so turn order is stable across runs.
    for (const entity of this.hostileUnits().sort((a, b) => a - b)) {
      if (!this.ctx.world.isAlive(entity)) continue;
      this.beginTurn(entity);

      if (this.ctx.world.isAlive(entity) && !isIncapacitated(this.ctx, entity)) {
        executeTelegraph(this.ctx, entity);
      }
      if (this.ctx.world.isAlive(entity)) {
        publishTelegraph(this.ctx, entity);
      }

      this.endTurn(entity);
    }
  }

  private checkOutcome(): BattleOutcome {
    const players = this.playerUnits().length;
    const hostiles = this.hostileUnits().length;
    if (players === 0 && hostiles === 0) return 'draw';
    if (players === 0) return 'hostile';
    if (hostiles === 0) return 'player';
    return null;
  }

  private finish(outcome: BattleOutcome): BattleOutcome {
    if (this.finished) return this.finished;
    this.finished = outcome;
    if (outcome) this.ctx.emit({ kind: 'battle.ended', victor: outcome, round: this.ctx.round });
    this.dispose();
    return outcome;
  }
}
