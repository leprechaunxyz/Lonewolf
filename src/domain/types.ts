export type OperatingMode = "observe" | "paper" | "live";
export type TraderStatus = "candidate" | "following" | "disqualified";
export type DisqualificationReason = "three_consecutive_losses" | "profit_protection_giveback";
export interface TraderRiskSnapshot {
  currentNetPnl: number;
  profitHighWaterMark: number;
  consecutiveLosses: number;
}
export interface TraderRiskDecision {
  disqualified: boolean;
  reasons: DisqualificationReason[];
  stopOpeningNewExposure: boolean;
}
export interface CopySizingInput {
  sourceAllocationFraction: number;
  ourPortfolioEquity: number;
  maxPositionNotional: number;
  remainingPortfolioCapacity: number;
  remainingTokenCapacity: number;
  remainingTraderCapacity: number;
}
export interface CopySizingResult {
  requestedNotional: number;
  allowedNotional: number;
  limitingCap: "position" | "portfolio" | "token" | "trader" | "none";
}
