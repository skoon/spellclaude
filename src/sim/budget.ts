import { TUNING } from '../content/tuning';

export interface BudgetLimits {
  readonly maxVectors: number;
  readonly maxTriggerDepth: number;
  readonly maxChainLinks: number;
  readonly maxStepsPerVector: number;
}

export type BudgetKind = 'vectors' | 'trigger_depth' | 'chain_links';

/**
 * Hard limits on one cast's expansion.
 *
 * A spell matrix that lets Fork trigger Fork is a combinatorial bomb — the
 * point of a crafting game is that players *will* find it. Rather than pretend
 * it cannot happen, every expansion path draws from a shared budget, and
 * exhausting it emits `budget.exceeded` so the truncation is visible in the log
 * instead of silently changing the outcome.
 */
export class SimulationBudget {
  private vectorsUsed = 0;
  private depth = 0;
  private chainsUsed = 0;
  private readonly reported = new Set<BudgetKind>();

  constructor(readonly limits: BudgetLimits = TUNING.simulation) {}

  /** Reserve one vector. Returns false when the budget is spent. */
  takeVector(): boolean {
    if (this.vectorsUsed >= this.limits.maxVectors) return false;
    this.vectorsUsed++;
    return true;
  }

  takeChainLink(): boolean {
    if (this.chainsUsed >= this.limits.maxChainLinks) return false;
    this.chainsUsed++;
    return true;
  }

  enterTrigger(): boolean {
    if (this.depth >= this.limits.maxTriggerDepth) return false;
    this.depth++;
    return true;
  }

  exitTrigger(): void {
    this.depth = Math.max(0, this.depth - 1);
  }

  get triggerDepth(): number {
    return this.depth;
  }

  get vectorCount(): number {
    return this.vectorsUsed;
  }

  /** True the first time a given limit is hit, so the event is emitted once per cast. */
  shouldReport(kind: BudgetKind): boolean {
    if (this.reported.has(kind)) return false;
    this.reported.add(kind);
    return true;
  }

  limitFor(kind: BudgetKind): number {
    switch (kind) {
      case 'vectors':
        return this.limits.maxVectors;
      case 'trigger_depth':
        return this.limits.maxTriggerDepth;
      case 'chain_links':
        return this.limits.maxChainLinks;
    }
  }

  /** Called once per cast; budgets are per-cast, not per-battle. */
  reset(): void {
    this.vectorsUsed = 0;
    this.depth = 0;
    this.chainsUsed = 0;
    this.reported.clear();
  }
}
