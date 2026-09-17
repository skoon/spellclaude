/**
 * Every balance constant in the game, in one file.
 *
 * These numbers are a first pass. The *formulas* around them are the designed
 * part; the constants are meant to be moved. Nothing else in `src/` should hold
 * a bare magic number that a designer would want to tune.
 */
export const TUNING = {
  /** Repeated copies of the same modifier cost more each time (anti-stacking). */
  modifierEscalation: 1.35,

  /** Hard ceiling; a spell above this fails to compile at all. */
  maxEntropyPerSpell: 60,

  simulation: {
    /** Total vectors one cast may ever produce, forks and bounces included. */
    maxVectors: 64,
    /** How deep trigger -> effect -> trigger chains may recurse. */
    maxTriggerDepth: 4,
    /** Upper bound on chain-arc links regardless of what the spell asks for. */
    maxChainLinks: 8,
    /** Steps a single vector may take before it is force-expired. */
    maxStepsPerVector: 40,
  },

  entropy: {
    /** Heat below this fraction of capacity never risks backlash. */
    safeFraction: 1.0,
    /** Backlash chance climbs by this much per point of heat over capacity. */
    riskPerOverheat: 0.06,
    /** Self-damage per point of overheat on a `surge`. */
    surgeSelfDamagePerPoint: 1.5,
    /** Damage dealt by a `wild_surge`, independent of overheat. */
    wildSurgeBaseDamage: 6,
  },

  knockback: {
    /** Impact damage = remainingDistance * this * (mass / referenceMass). */
    impactDamagePerTile: 3,
    referenceMass: 10,
    /** A body slammed into another splits the impact with it. */
    collateralFraction: 0.6,
  },

  combos: {
    /** Bonus damage multiplier when Kinetic force meets a Frozen target. */
    shatterMultiplier: 2.5,
    /** Voltage damage multiplier against a Wet target. */
    conductionMultiplier: 1.75,
    /** Pyro damage multiplier against an Oiled target. */
    ignitionMultiplier: 1.6,
    /** Damage of the detonation when Pyro meets a toxic cloud. */
    toxicDetonationPower: 12,
  },

  surfaces: {
    /** Fuel a fire consumes from its own tile each round. */
    fireBurnRate: 1,
    /** Chance-free deterministic spread: fire spreads to every adjacent flammable tile. */
    fireSpreadRadius: 1,
    /** Fuel a newly spread fire starts with. */
    fireSpreadAmount: 2,
    /** Steam produced when fire meets water. */
    steamAmount: 3,
    steamDuration: 2,
  },

  statuses: {
    burningDamagePerStack: 4,
    poisonedDamagePerStack: 3,
    corrodedArmorReduction: 2,
    chilledApPenalty: 1,
    /** Chilled stacks needed to freeze. */
    chilledToFrozen: 2,
    frozenDuration: 2,
    shockedApPenalty: 1,
  },

  ai: {
    /**
     * Offence and movement share one 0..1 scale so they are directly
     * comparable. Offence can reach 1.0; movement is capped below it, so a unit
     * that can attack does, and a unit that cannot repositions instead.
     */
    offence: {
      damage: 0.55,
      lethal: 0.35,
      exploit: 0.2,
      friendlyFire: 0.6,
    },
    /** Relative importance of the things that make a tile worth standing on. */
    positional: {
      positioning: 0.9,
      cover: 0.8,
      safety: 1.4,
      selfPreservation: 1.2,
    },
    /** Ceiling on a movement score: the best possible move is worth this much. */
    movementCeiling: 0.55,
    /**
     * Amplifies how much of that ceiling a given improvement claims. Raw
     * positional improvements are small numbers; without gain, a unit crossing
     * the map never scores high enough to beat doing nothing.
     */
    movementGain: 6,
    /** Attacks after moving are discounted against attacks from where you stand. */
    moveAndShootDiscount: 0.9,
    /**
     * Scores below this are treated as "no worthwhile action". Kept just above
     * zero so a move that improves nothing loses to holding position, rather
     * than tying with it and making the unit jitter.
     */
    actionFloor: 0.01,
    /** Cap on candidate move tiles scored per turn, to keep the search bounded. */
    maxMoveCandidates: 24,
  },
} as const;
