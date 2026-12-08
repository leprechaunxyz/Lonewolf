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
  it("requires exactly the five supported scoring weights",()=>{
    const {sampleReliability,...four}=weights;
    expect(()=>scoreTraderCandidate(performance,four as any,targets)).toThrow(/All five scoring weights/);
    expect(()=>scoreTraderCandidate(performance,{...weights,extra:0} as any,targets)).toThrow(/All five scoring weights/);
  });
  it("rejects malformed performance metrics instead of rewarding them",()=>{
    expect(()=>scoreTraderCandidate({...performance,maxDrawdownFraction:Number.NaN},weights,targets)).toThrow(/maxDrawdownFraction must be finite/);
    expect(()=>scoreTraderCandidate({...performance,maxDrawdownFraction:-0.1},weights,targets)).toThrow(/must be non-negative/);
    expect(scoreTraderCandidate({...performance,maxDrawdownFraction:1.5},weights,targets).components.drawdown).toBe(0);
    expect(()=>scoreTraderCandidate({...performance,winRate:1.2},weights,targets)).toThrow(/winRate must be between 0 and 1/);
    expect(()=>scoreTraderCandidate({...performance,completedTrades:1.5},weights,targets)).toThrow(/completedTrades must be a non-negative safe integer/);
    expect(()=>scoreTraderCandidate(performance,weights,{...targets,maximumDrawdownFraction:1.2})).toThrow(/Scoring targets/);
    expect(()=>scoreTraderCandidate({...performance,wins:14},weights,targets)).toThrow(/winRate does not reconcile/);
    expect(()=>scoreTraderCandidate({...performance,profitFactor:null,losses:5},weights,targets)).toThrow(/profitFactor does not reconcile/);
    expect(()=>scoreTraderCandidate({...performance,wins:16,losses:5,winRate:0.8},weights,targets)).toThrow(/win\/loss counts are inconsistent/);
    expect(()=>scoreTraderCandidate({...performance,profitFactor:0},weights,targets)).toThrow(/profitFactor does not reconcile with win\/loss counts/);
    expect(()=>scoreTraderCandidate({...performance,feesQuote:Number.NaN},weights,targets)).toThrow(/feesQuote must be finite/);
    expect(()=>scoreTraderCandidate({...performance,feesQuote:-1},weights,targets)).toThrow(/feesQuote must be non-negative/);
    expect(()=>scoreTraderCandidate({...performance,maxDrawdownQuote:-1},weights,targets)).toThrow(/maxDrawdownQuote must be non-negative/);
    expect(()=>scoreTraderCandidate({...performance,grossPnlQuote:100,netPnlQuote:110},weights,targets)).toThrow(/cannot exceed grossPnlQuote/);
    expect(()=>scoreTraderCandidate({...performance,netPnlQuote:139},weights,targets)).toThrow(/does not reconcile with gross PnL and fees/);
    expect(()=>scoreTraderCandidate({...performance,consecutiveLosses:6},weights,targets)).toThrow(/win\/loss counts are inconsistent/);
  });
  it("treats a null profit factor as infinite only when there are wins and no losses",()=>{
    const result=scoreTraderCandidate({...performance,wins:20,losses:0,winRate:1,profitFactor:null},weights,targets);
    expect(result.components.profitFactor).toBe(1);
  });
  it("ranks by score with deterministic address tie-break", () => {
    const a = scoreTraderCandidate(performance, weights, targets);
    const b = { ...a, address: "wallet-B", score: a.score };
    expect(rankTraderCandidates([b, a]).map(x => x.address)).toEqual(["wallet-A", "wallet-B"]);
  });
});
