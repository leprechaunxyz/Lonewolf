import type { RollingTraderPerformance } from "./rolling-performance.js";

export interface TraderScoringWeights {
  return: number;
  winRate: number;
  profitFactor: number;
  drawdown: number;
  sampleReliability: number;
}
export interface TraderScoringTargets {
  targetReturnFraction: number;
  targetProfitFactor: number;
  maximumDrawdownFraction: number;
  minimumTradeSample: number;
}
export interface TraderScore {
  address: string;
  score: number;
  components: {
    return: number;
    winRate: number;
    profitFactor: number;
    drawdown: number;
    sampleReliability: number;
  };
}

/** Explicit weights/targets only; no unapproved ranking defaults are embedded. */
export function scoreTraderCandidate(
  performance: RollingTraderPerformance,
  weights: TraderScoringWeights,
  targets: TraderScoringTargets
): TraderScore {
  const weightEntries = Object.entries(weights) as Array<[keyof TraderScoringWeights, number]>;
  let weightTotal = 0;
  for (const [key, value] of weightEntries) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError("Weight " + key + " must be finite and non-negative");
    weightTotal += value;
  }
  if (Math.abs(weightTotal - 1) > 1e-9) throw new RangeError("Scoring weights must sum to 1");
  if (!Number.isFinite(targets.targetReturnFraction) || targets.targetReturnFraction <= 0 ||
      !Number.isFinite(targets.targetProfitFactor) || targets.targetProfitFactor <= 0 ||
      !Number.isFinite(targets.maximumDrawdownFraction) || targets.maximumDrawdownFraction <= 0 ||
      !Number.isInteger(targets.minimumTradeSample) || targets.minimumTradeSample < 1) {
    throw new RangeError("Scoring targets must be positive and valid");
  }

  const components = {
    return: clamp(performance.averageReturnFraction / targets.targetReturnFraction),
    winRate: clamp(performance.winRate),
    profitFactor: performance.profitFactor === null
      ? 1
      : clamp(performance.profitFactor / targets.targetProfitFactor),
    drawdown: 1 - clamp(performance.maxDrawdownFraction / targets.maximumDrawdownFraction),
    sampleReliability: clamp(performance.completedTrades / targets.minimumTradeSample)
  };
  const score = Object.entries(components).reduce((sum, [key, value]) => {
    return sum + value * weights[key as keyof TraderScoringWeights];
  }, 0) * 100;
  return { address: performance.traderAddress, score, components };
}

export function rankTraderCandidates(scores: TraderScore[]): TraderScore[] {
  return [...scores].sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
