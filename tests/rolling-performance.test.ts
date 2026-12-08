import { describe, expect, it } from "vitest";
import { analyzeRollingPerformance, qualifyTrader, TRADER_EVALUATION_WINDOW_MS, type CompletedTrade } from "../src/analytics/rolling-performance.js";

const now = 2_000_000_000_000;
function trade(id: string, pnl: number, daysAgo = 1): CompletedTrade {
  return {
    tradeId: id, traderAddress: "trader-A", closedAt: now - daysAgo * 86_400_000,
    netPnlQuote: pnl, grossPnlQuote: pnl + 0.1, feesQuote: 0.1, entryNotionalQuote: 100
  };
}

describe("rolling trader performance", () => {
  it("uses the rolling five-day window and excludes other traders", () => {
    const result = analyzeRollingPerformance([
      trade("old", 100, 6), trade("a", 10), trade("b", -5),
      { ...trade("other", 900), traderAddress: "trader-B" }
    ], "trader-A", now);
    expect(result.completedTrades).toBe(2);
    expect(result.netPnlQuote).toBe(5);
    expect(result.consecutiveLosses).toBe(1);
    expect(result.windowStart).toBe(now - TRADER_EVALUATION_WINDOW_MS);
  });

  it("calculates profit factor and drawdown from ordered net PnL", () => {
    const result = analyzeRollingPerformance([
      trade("a", 20, 3), trade("b", -5, 2), trade("c", 10, 1)
    ], "trader-A", now);
    expect(result.profitFactor).toBe(6);
    expect(result.maxDrawdownQuote).toBe(5);
    expect(result.maxDrawdownFraction).toBeCloseTo(0.25);
  });

  it("preserves drawdown fractions above 100% when the equity curve falls below zero",()=>{
    const result=analyzeRollingPerformance([trade("profit",10,2),trade("giveback",-20,1)],"trader-A",now);
    expect(result.maxDrawdownQuote).toBe(20);
    expect(result.maxDrawdownFraction).toBe(2);
  });

  it("does not qualify when the sample is too small or loss streak is disqualifying", () => {
    const performance = analyzeRollingPerformance([trade("a", 5), trade("b", -1), trade("c", -1), trade("d", -1)], "trader-A", now);
    const result = qualifyTrader(performance, {
      minimumCompletedTrades: 5, minimumNetPnlQuote: 0, minimumWinRate: 0,
      maximumDrawdownFraction: 1
    });
    expect(result.qualified).toBe(false);
    expect(result.reasons).toContain("insufficient_trade_sample");
    expect(result.reasons).toContain("three_consecutive_losses");
  });

  it("rejects per-trade PnL that does not reconcile with gross PnL and fees",()=>{
    const invalid={...trade("bad",10),netPnlQuote:9.5};
    expect(()=>analyzeRollingPerformance([invalid],"trader-A",now)).toThrow(/Trade net PnL does not reconcile with gross PnL and fees/);
  });

  it("rejects duplicate trade IDs", () => {
    expect(() => analyzeRollingPerformance([trade("same", 1), trade("same", 2)], "trader-A", now)).toThrow(/unique/);
  });
});
