import { describe, expect, it } from "vitest";
import { evaluateTraderRisk, updateProfitHighWaterMark } from "../src/domain/trader-risk.js";
describe("evaluateTraderRisk", () => {
  it("does not disqualify before three consecutive losses", () => {
    expect(evaluateTraderRisk({ currentNetPnl: 12, profitHighWaterMark: 20, consecutiveLosses: 2 }).disqualified).toBe(false);
  });
  it("disqualifies at three consecutive losing trades", () => {
    expect(evaluateTraderRisk({ currentNetPnl: 12, profitHighWaterMark: 20, consecutiveLosses: 3 }).reasons).toContain("three_consecutive_losses");
  });
  it("triggers 50% giveback at the boundary", () => {
    expect(evaluateTraderRisk({ currentNetPnl: 25, profitHighWaterMark: 50, consecutiveLosses: 0 }).reasons).toContain("profit_protection_giveback");
  });
  it("does not trigger before 50% giveback", () => {
    expect(evaluateTraderRisk({ currentNetPnl: 25.01, profitHighWaterMark: 50, consecutiveLosses: 0 }).disqualified).toBe(false);
  });
  it("does not lower the high-water mark during a drawdown", () => {
    expect(updateProfitHighWaterMark(50, 25)).toBe(50);
    expect(updateProfitHighWaterMark(50, 60)).toBe(60);
  });
  it("reports both independent rules", () => {
    expect(evaluateTraderRisk({ currentNetPnl: 25, profitHighWaterMark: 50, consecutiveLosses: 3 }).reasons)
      .toEqual(["three_consecutive_losses", "profit_protection_giveback"]);
  });
  it("rejects invalid snapshots", () => {
    expect(() => evaluateTraderRisk({ currentNetPnl: Number.NaN, profitHighWaterMark: 50, consecutiveLosses: 0 })).toThrow();
  });
});
