import type { TraderRiskDecision, TraderRiskSnapshot } from "./types.js";
const GIVEBACK_FRACTION = 0.5;
const CONSECUTIVE_LOSS_LIMIT = 3;

/** Evaluate trader disqualification. Persisted profit high-water marks must never be lowered during drawdown. */
export function evaluateTraderRisk(snapshot: TraderRiskSnapshot): TraderRiskDecision {
  validateFinite(snapshot.currentNetPnl, "currentNetPnl");
  validateFinite(snapshot.profitHighWaterMark, "profitHighWaterMark");
  if (!Number.isInteger(snapshot.consecutiveLosses) || snapshot.consecutiveLosses < 0) {
    throw new RangeError("consecutiveLosses must be a non-negative integer");
  }
  const reasons: TraderRiskDecision["reasons"] = [];
  if (snapshot.consecutiveLosses >= CONSECUTIVE_LOSS_LIMIT) reasons.push("three_consecutive_losses");
  const peak = Math.max(0, snapshot.profitHighWaterMark);
  if (peak > 0 && peak - snapshot.currentNetPnl >= peak * GIVEBACK_FRACTION) {
    reasons.push("profit_protection_giveback");
  }
  return { disqualified: reasons.length > 0, reasons, stopOpeningNewExposure: reasons.length > 0 };
}

/** Update a profit high-water mark without ever moving it downward. */
export function updateProfitHighWaterMark(previousPeak: number, currentNetPnl: number): number {
  validateFinite(previousPeak, "previousPeak");
  validateFinite(currentNetPnl, "currentNetPnl");
  return Math.max(previousPeak, currentNetPnl, 0);
}
function validateFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new RangeError(name + " must be finite");
}
