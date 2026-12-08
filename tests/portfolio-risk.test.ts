import { describe, expect, it } from "vitest";
import { evaluatePortfolioRisk } from "../src/portfolio/portfolio-risk.js";

const limits = {
  maxDailyLossQuote: 100, maxDrawdownFraction: 0.2,
  maxTotalOpenExposureQuote: 500, maxTokenExposureQuote: 200, maxTraderExposureQuote: 250
};
const snapshot = {
  dailyNetPnl: 0, equity: 1000, equityHighWaterMark: 1000,
  totalOpenExposure: 100, tokenExposure: 50, traderExposure: 50,
  emergencyStopEngaged: false
};

describe("evaluatePortfolioRisk", () => {
  it("allows exposure below all configured limits", () => {
    expect(evaluatePortfolioRisk(snapshot, limits).allowNewExposure).toBe(true);
  });
  it("blocks new exposure at a token cap", () => {
    const result = evaluatePortfolioRisk({ ...snapshot, tokenExposure: 200 }, limits);
    expect(result.allowNewExposure).toBe(false);
    expect(result.reasons).toContain("token_exposure_limit");
    expect(result.haltTrading).toBe(false);
  });
  it("halts trading when daily loss limit is reached", () => {
    const result = evaluatePortfolioRisk({ ...snapshot, dailyNetPnl: -100 }, limits);
    expect(result.haltTrading).toBe(true);
    expect(result.reasons).toContain("daily_loss_limit");
  });
  it("halts trading when emergency stop is engaged", () => {
    expect(evaluatePortfolioRisk({ ...snapshot, emergencyStopEngaged: true }, limits).haltTrading).toBe(true);
  });
  it("rejects missing/invalid configuration values", () => {
    expect(() => evaluatePortfolioRisk(snapshot, { ...limits, maxDailyLossQuote: -1 })).toThrow();
  });
});
