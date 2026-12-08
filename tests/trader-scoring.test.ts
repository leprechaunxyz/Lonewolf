import { describe, expect, it } from "vitest";
import { scoreTraderCandidate, rankTraderCandidates } from "../src/analytics/trader-scoring.js";
import type { RollingTraderPerformance } from "../src/analytics/rolling-performance.js";

const weights = { return: 0.25, winRate: 0.2, profitFactor: 0.2, drawdown: 0.2, sampleReliability: 0.15 };
const targets = { targetReturnFraction: 0.1, targetProfitFactor: 3, maximumDrawdownFraction: 0.3, minimumTradeSample: 20 };
const performance: RollingTraderPerformance = {
  traderAddress: "wallet-A", windowStart: 1, windowEnd: 2, completedTrades: 20,
  wins: 15, losses: 5, winRate: 0.75, grossPnlQuote: 150, netPnlQuote: 140,
  feesQuote: 10, profitFactor: 3, maxDrawdownQuote: 10, maxDrawdownFraction: 0.1,
  consecutiveLosses: 0, averageReturnFraction: 0.1
};

describe("trader scoring", () => {
  it("calculates a transparent weighted score and components", () => {
    const result = scoreTraderCandidate(performance, weights, targets);
    expect(result.score).toBeCloseTo(88.3333333);
    expect(result.components.sampleReliability).toBe(1);
  });
  it("requires weights to sum to one", () => {
    expect(() => scoreTraderCandidate(performance, { ...weights, return: 0.1 }, targets)).toThrow(/sum to 1/);
  });
  it("ranks by score with deterministic address tie-break", () => {
    const a = scoreTraderCandidate(performance, weights, targets);
    const b = { ...a, address: "wallet-B", score: a.score };
    expect(rankTraderCandidates([b, a]).map(x => x.address)).toEqual(["wallet-A", "wallet-B"]);
  });
});
