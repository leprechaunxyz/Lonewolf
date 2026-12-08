import { describe, expect, it } from "vitest";
import { planCopyBuy, planCopySell } from "../src/copy-trading/copy-planner.js";

describe("copy planner", () => {
  it("copies source portfolio allocation rather than absolute trade size", () => {
    const plan = planCopyBuy({
      sourceTradeNotionalQuote: 100, sourcePortfolioEquityQuote: 1000,
      ourPortfolioEquityQuote: 500, executionPriceQuotePerToken: 2,
      maxAllowedNotionalQuote: 500, traderDisqualified: false, portfolioAllowsNewExposure: true, tokenSafetyApproved: true
    });
    expect(plan).toEqual({
      action: "buy", requestedNotionalQuote: 50, allowedNotionalQuote: 50,
      tokenQuantity: 25, capped: false
    });
  });

  it("caps a copied buy at our available risk capacity", () => {
    const plan = planCopyBuy({
      sourceTradeNotionalQuote: 100, sourcePortfolioEquityQuote: 1000,
      ourPortfolioEquityQuote: 500, executionPriceQuotePerToken: 2,
      maxAllowedNotionalQuote: 20, traderDisqualified: false, portfolioAllowsNewExposure: true, tokenSafetyApproved: true
    });
    expect(plan.action).toBe("buy");
    if (plan.action === "buy") {
      expect(plan.requestedNotionalQuote).toBe(50);
      expect(plan.allowedNotionalQuote).toBe(20);
      expect(plan.capped).toBe(true);
    }
  });

  it("does not open new exposure after either risk gate blocks", () => {
    const plan = planCopyBuy({
      sourceTradeNotionalQuote: 100, sourcePortfolioEquityQuote: 1000,
      ourPortfolioEquityQuote: 500, executionPriceQuotePerToken: 2,
      maxAllowedNotionalQuote: 50, traderDisqualified: true, portfolioAllowsNewExposure: true, tokenSafetyApproved: true
    });
    expect(plan).toEqual({ action: "skip", reason: "trader_disqualified" });
  });

  it("blocks buys when token safety policy rejects the mint", () => {
    const plan = planCopyBuy({
      sourceTradeNotionalQuote: 100, sourcePortfolioEquityQuote: 1000,
      ourPortfolioEquityQuote: 500, executionPriceQuotePerToken: 2,
      maxAllowedNotionalQuote: 50, traderDisqualified: false,
      portfolioAllowsNewExposure: true, tokenSafetyApproved: false
    });
    expect(plan).toEqual({ action: "skip", reason: "token_safety_blocked" });
  });

  it("mirrors partial sells as the same fraction of our position", () => {
    expect(planCopySell({ sourcePositionBefore: 100, sourceQuantitySold: 25, ourCurrentPosition: 10 }))
      .toEqual({ action: "sell", sourceExitFraction: 0.25, tokenQuantity: 2.5 });
  });

  it("rejects source sells larger than the source position", () => {
    expect(() => planCopySell({ sourcePositionBefore: 10, sourceQuantitySold: 11, ourCurrentPosition: 2 })).toThrow();
  });
});
