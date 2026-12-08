export interface BuyCopyInput {
  sourceTradeNotionalQuote: number;
  sourcePortfolioEquityQuote: number;
  ourPortfolioEquityQuote: number;
  executionPriceQuotePerToken: number;
  maxAllowedNotionalQuote: number;
  traderDisqualified: boolean;
  portfolioAllowsNewExposure: boolean;
  tokenSafetyApproved: boolean;
}

export interface SellCopyInput {
  sourcePositionBefore: number;
  sourceQuantitySold: number;
  ourCurrentPosition: number;
}

export type CopyPlan =
  | { action: "buy"; requestedNotionalQuote: number; allowedNotionalQuote: number; tokenQuantity: number; capped: boolean }
  | { action: "sell"; tokenQuantity: number; sourceExitFraction: number }
  | { action: "skip"; reason: string };

/**
 * Mirrors the source trader's portfolio-relative buy allocation, never their
 * absolute dollar amount. Exits mirror the fraction of the source position sold,
 * so partial exits remain proportional even if our entry was capped.
 */
export function planCopyBuy(input: BuyCopyInput): CopyPlan {
  const positive = [
    ["sourceTradeNotionalQuote", input.sourceTradeNotionalQuote],
    ["sourcePortfolioEquityQuote", input.sourcePortfolioEquityQuote],
    ["ourPortfolioEquityQuote", input.ourPortfolioEquityQuote],
    ["executionPriceQuotePerToken", input.executionPriceQuotePerToken]
  ] as const;
  for (const [key, value] of positive) {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(key + " must be finite and greater than zero");
  }
  if (!Number.isFinite(input.maxAllowedNotionalQuote) || input.maxAllowedNotionalQuote < 0) {
    throw new RangeError("maxAllowedNotionalQuote must be finite and non-negative");
  }
  if (input.traderDisqualified) return { action: "skip", reason: "trader_disqualified" };
  if (!input.portfolioAllowsNewExposure) return { action: "skip", reason: "portfolio_risk_blocked" };
  if (!input.tokenSafetyApproved) return { action: "skip", reason: "token_safety_blocked" };

  const sourceAllocation = input.sourceTradeNotionalQuote / input.sourcePortfolioEquityQuote;
  const requestedNotionalQuote = sourceAllocation * input.ourPortfolioEquityQuote;
  const allowedNotionalQuote = Math.min(requestedNotionalQuote, input.maxAllowedNotionalQuote);
  if (allowedNotionalQuote <= 0) return { action: "skip", reason: "no_remaining_exposure_capacity" };
  return {
    action: "buy",
    requestedNotionalQuote,
    allowedNotionalQuote,
    tokenQuantity: allowedNotionalQuote / input.executionPriceQuotePerToken,
    capped: allowedNotionalQuote < requestedNotionalQuote
  };
}

export function planCopySell(input: SellCopyInput): CopyPlan {
  for (const [key, value] of Object.entries(input)) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(key + " must be finite and non-negative");
  }
  if (input.sourcePositionBefore <= 0 || input.sourceQuantitySold <= 0 || input.ourCurrentPosition <= 0) {
    return { action: "skip", reason: "no_mirrorable_open_position" };
  }
  if (input.sourceQuantitySold > input.sourcePositionBefore) {
    throw new RangeError("sourceQuantitySold cannot exceed sourcePositionBefore");
  }
  const sourceExitFraction = input.sourceQuantitySold / input.sourcePositionBefore;
  return {
    action: "sell",
    sourceExitFraction,
    tokenQuantity: Math.min(input.ourCurrentPosition, input.ourCurrentPosition * sourceExitFraction)
  };
}
