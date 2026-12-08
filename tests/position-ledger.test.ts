import { describe, expect, it } from "vitest";
import { PositionLedger } from "../src/portfolio/position-ledger.js";
import type { WalletActivityEvent } from "../src/ingestion/events.js";

function event(overrides: Partial<WalletActivityEvent> = {}): WalletActivityEvent {
  return {
    eventId: "e1", signature: "sig1", slot: 1, eventIndex: 0, blockTime: 1_700_000_000,
    walletAddress: "copy-wallet", classification: "swap_trade", tokenMint: "TOKEN",
    side: "buy", tokenAmount: 10, quoteMint: "USDC", quoteAmount: 100,
    feeQuoteAmount: 1, sourceTraderAddress: "source-wallet", ...overrides
  };
}

describe("PositionLedger", () => {
  it("tracks average-cost buys and realizes net PnL on a partial sell", () => {
    const ledger = new PositionLedger();
    ledger.apply(event());
    ledger.apply(event({ eventId: "e2", signature: "sig2", slot: 2, side: "buy", tokenAmount: 10, quoteAmount: 200, feeQuoteAmount: 1 }));
    ledger.apply(event({ eventId: "e3", signature: "sig3", slot: 3, side: "sell", tokenAmount: 5, quoteAmount: 90, feeQuoteAmount: 1 }));
    const snapshot = ledger.snapshot();
    expect(snapshot.positions[0]?.quantity).toBe(15);
    expect(snapshot.positions[0]?.averageCostQuote).toBe(15.15);
    expect(snapshot.realizedPnlQuote).toBeCloseTo(13.25);
  });

  it("ignores transfers and other non-trade activity", () => {
    const ledger = new PositionLedger();
    expect(ledger.apply(event({ classification: "transfer", side: undefined, tokenMint: undefined, quoteMint: undefined, tokenAmount: undefined, quoteAmount: undefined }))).toBe("ignored");
    expect(ledger.snapshot().positions).toHaveLength(0);
    expect(ledger.snapshot().ignoredEventCount).toBe(1);
  });

  it("is idempotent for duplicate event IDs", () => {
    const ledger = new PositionLedger();
    ledger.apply(event());
    expect(ledger.apply(event())).toBe("duplicate");
    expect(ledger.snapshot().positions[0]?.quantity).toBe(10);
  });

  it("rejects oversells instead of inventing missing inventory", () => {
    const ledger = new PositionLedger();
    expect(() => ledger.apply(event({ side: "sell" }))).toThrow(/Sell exceeds/);
  });

  it("rejects out-of-order activity", () => {
    const ledger = new PositionLedger();
    ledger.apply(event({ slot: 10 }));
    expect(() => ledger.apply(event({ eventId: "older", slot: 9 }))).toThrow(/Out-of-order/);
  });
});
