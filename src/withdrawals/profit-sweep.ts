export interface ProfitSweepInput {
  triggerId: string;
  realizedNetProfitSinceLastSweep: number;
  configuredProfitThreshold: number;
  configuredTransferAmount: number;
  availableWalletBalance: number;
  operatingReserve: number;
  estimatedNetworkFee: number;
  destinationAddress: string;
  destinationAllowlisted: boolean;
  operatingMode: "observe" | "paper" | "live";
  liveWithdrawalAuthorized: boolean;
  tradingPaused: boolean;
  alreadyProcessed: boolean;
}

export type ProfitSweepDecision =
  | { eligible: false; reason: string }
  | { eligible: true; triggerId: string; amount: number; destinationAddress: string; reserveAfterTransfer: number };

/**
 * Plans a withdrawal only. It never signs or submits a transaction and never
 * changes trading PnL. A caller must persist the trigger ID before submission
 * and reconcile the chain result before marking the sweep confirmed.
 */
export function planProfitSweep(input: ProfitSweepInput): ProfitSweepDecision {
  for (const [key, value] of Object.entries({
    realizedNetProfitSinceLastSweep: input.realizedNetProfitSinceLastSweep,
    configuredProfitThreshold: input.configuredProfitThreshold,
    configuredTransferAmount: input.configuredTransferAmount,
    availableWalletBalance: input.availableWalletBalance,
    operatingReserve: input.operatingReserve,
    estimatedNetworkFee: input.estimatedNetworkFee
  })) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(key + " must be finite and non-negative");
  }
  if (!input.triggerId || !input.destinationAddress) throw new Error("Trigger ID and destination are required");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input.destinationAddress)) return { eligible: false, reason: "destination_address_invalid" };
  if (input.alreadyProcessed) return { eligible: false, reason: "trigger_already_processed" };
  if (input.operatingMode !== "live") return { eligible: false, reason: "withdrawals_disabled_outside_live_mode" };
  if (!input.liveWithdrawalAuthorized) return { eligible: false, reason: "operator_authorization_missing" };
  if (input.tradingPaused) return { eligible: false, reason: "global_pause_engaged" };
  if (!input.destinationAllowlisted) return { eligible: false, reason: "destination_not_allowlisted" };
  if (input.configuredProfitThreshold <= 0 || input.configuredTransferAmount <= 0) {
    return { eligible: false, reason: "withdrawal_configuration_incomplete" };
  }
  if (input.realizedNetProfitSinceLastSweep < input.configuredProfitThreshold) {
    return { eligible: false, reason: "profit_threshold_not_reached" };
  }
  if (input.configuredTransferAmount > input.realizedNetProfitSinceLastSweep) {
    return { eligible: false, reason: "transfer_exceeds_realized_profit" };
  }
  const reserveAfterTransfer = input.availableWalletBalance - input.configuredTransferAmount - input.estimatedNetworkFee;
  if (reserveAfterTransfer < input.operatingReserve) {
    return { eligible: false, reason: "operating_reserve_would_be_breached" };
  }
  return {
    eligible: true,
    triggerId: input.triggerId,
    amount: input.configuredTransferAmount,
    destinationAddress: input.destinationAddress,
    reserveAfterTransfer
  };
}
