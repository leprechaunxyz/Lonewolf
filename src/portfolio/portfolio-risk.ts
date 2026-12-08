export interface PortfolioRiskSnapshot {
  dailyNetPnl: number;
  equity: number;
  equityHighWaterMark: number;
  totalOpenExposure: number;
  tokenExposure: number;
  traderExposure: number;
  emergencyStopEngaged: boolean;
}

export interface PortfolioRiskLimits {
  maxDailyLossQuote: number;
  maxDrawdownFraction: number;
  maxTotalOpenExposureQuote: number;
  maxTokenExposureQuote: number;
  maxTraderExposureQuote: number;
}

export interface PortfolioRiskDecision {
  allowNewExposure: boolean;
  haltTrading: boolean;
  reasons: string[];
}

/** Every limit is mandatory and explicitly configured; this module supplies no defaults. */
export function evaluatePortfolioRisk(
  snapshot: PortfolioRiskSnapshot,
  limits: PortfolioRiskLimits
): PortfolioRiskDecision {
  const numericValues = Object.entries(snapshot).filter(([key]) => key !== "emergencyStopEngaged");
  for (const [key, value] of numericValues) {
    if (!Number.isFinite(value as number)) throw new RangeError(key + " must be finite");
  }
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(key + " must be finite and non-negative");
  }
  if (snapshot.equityHighWaterMark < 0 || snapshot.equity < 0) {
    throw new RangeError("equity values cannot be negative");
  }

  const reasons: string[] = [];
  if (snapshot.emergencyStopEngaged) reasons.push("emergency_stop");
  if (snapshot.dailyNetPnl <= -limits.maxDailyLossQuote && limits.maxDailyLossQuote > 0) {
    reasons.push("daily_loss_limit");
  }
  const drawdown = snapshot.equityHighWaterMark > 0
    ? (snapshot.equityHighWaterMark - snapshot.equity) / snapshot.equityHighWaterMark
    : 0;
  if (drawdown >= limits.maxDrawdownFraction && limits.maxDrawdownFraction > 0) {
    reasons.push("portfolio_drawdown_limit");
  }
  if (snapshot.totalOpenExposure >= limits.maxTotalOpenExposureQuote && limits.maxTotalOpenExposureQuote > 0) {
    reasons.push("total_exposure_limit");
  }
  if (snapshot.tokenExposure >= limits.maxTokenExposureQuote && limits.maxTokenExposureQuote > 0) {
    reasons.push("token_exposure_limit");
  }
  if (snapshot.traderExposure >= limits.maxTraderExposureQuote && limits.maxTraderExposureQuote > 0) {
    reasons.push("trader_exposure_limit");
  }

  const haltTrading = reasons.some((reason) =>
    ["emergency_stop", "daily_loss_limit", "portfolio_drawdown_limit"].includes(reason)
  );
  return { allowNewExposure: reasons.length === 0, haltTrading, reasons };
}
