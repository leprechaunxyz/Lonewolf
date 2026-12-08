import { describe, expect, it } from "vitest";
import { planProfitSweep, type ProfitSweepInput } from "../src/withdrawals/profit-sweep.js";
const base: ProfitSweepInput = {
  triggerId: "profit-peak-1", realizedNetProfitSinceLastSweep: 100,
  configuredProfitThreshold: 50, configuredTransferAmount: 40,
  availableWalletBalance: 100, operatingReserve: 50, estimatedNetworkFee: 1,
  destinationAddress: "So11111111111111111111111111111111111111112", destinationAllowlisted: true,
  operatingMode: "live", liveWithdrawalAuthorized: true,
  tradingPaused: false, alreadyProcessed: false
};
describe("planProfitSweep", () => {
  it("plans only the configured amount and preserves the reserve", () => {
    expect(planProfitSweep(base)).toEqual({
      eligible: true, triggerId: "profit-peak-1", amount: 40,
      destinationAddress: "So11111111111111111111111111111111111111112", reserveAfterTransfer: 59
    });
  });
  it("disables sweeps outside live mode or without explicit authorization", () => {
    expect(planProfitSweep({ ...base, operatingMode: "paper" })).toMatchObject({ eligible: false, reason: "withdrawals_disabled_outside_live_mode" });
    expect(planProfitSweep({ ...base, liveWithdrawalAuthorized: false })).toMatchObject({ eligible: false, reason: "operator_authorization_missing" });
  });
  it("blocks unallowlisted destinations, global pause, and duplicate triggers", () => {
    expect(planProfitSweep({ ...base, destinationAllowlisted: false })).toMatchObject({ eligible: false, reason: "destination_not_allowlisted" });
    expect(planProfitSweep({ ...base, tradingPaused: true })).toMatchObject({ eligible: false, reason: "global_pause_engaged" });
    expect(planProfitSweep({ ...base, alreadyProcessed: true })).toMatchObject({ eligible: false, reason: "trigger_already_processed" });
  });
  it("rejects malformed destination addresses even when marked allowlisted", () => {
    expect(planProfitSweep({ ...base, destinationAddress: "main-wallet" })).toMatchObject({ eligible: false, reason: "destination_address_invalid" });
  });
  it("requires realized profit and adequate reserve", () => {
    expect(planProfitSweep({ ...base, realizedNetProfitSinceLastSweep: 49 })).toMatchObject({ eligible: false, reason: "profit_threshold_not_reached" });
    expect(planProfitSweep({ ...base, availableWalletBalance: 60 })).toMatchObject({ eligible: false, reason: "operating_reserve_would_be_breached" });
  });
});
