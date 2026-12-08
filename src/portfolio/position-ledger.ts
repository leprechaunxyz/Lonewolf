import { validateWalletActivityEvent, type WalletActivityEvent } from "../ingestion/events.js";

export interface PositionLedgerEntry {
  walletAddress: string;
  sourceTraderAddress: string;
  tokenMint: string;
  quoteMint: string;
  quantity: number;
  averageCostQuote: number;
  costBasisQuote: number;
  realizedPnlQuote: number;
  feesQuote: number;
  lastSlot: number;
  lastEventIndex: number;
}

export interface LedgerSnapshot {
  positions: PositionLedgerEntry[];
  realizedPnlQuote: number;
  feesQuote: number;
  processedEventCount: number;
  ignoredEventCount: number;
}

/**
 * Deterministic average-cost ledger for normalized swap events.
 *
 * The caller must provide transaction events in ascending (slot,eventIndex) order.
 * Non-swap activity is counted but ignored. Duplicate event IDs are idempotently
 * ignored. This ledger intentionally refuses oversells and out-of-order input
 * rather than guessing at missing history or silently manufacturing PnL.
 */
export class PositionLedger {
  private readonly positions = new Map<string, PositionLedgerEntry>();
  private readonly processed = new Set<string>();
  private realizedPnlQuote = 0;
  private feesQuote = 0;
  private ignoredEventCount = 0;
  private lastOrder: { slot: number; eventIndex: number } | undefined;

  apply(event: WalletActivityEvent): "applied" | "duplicate" | "ignored" {
    validateWalletActivityEvent(event);
    if (this.processed.has(event.eventId)) return "duplicate";

    if (this.lastOrder &&
      (event.slot < this.lastOrder.slot ||
       (event.slot === this.lastOrder.slot && event.eventIndex < this.lastOrder.eventIndex))) {
      throw new Error("Out-of-order event: ledger requires ascending slot and eventIndex");
    }

    if (event.classification !== "swap_trade") {
      this.processed.add(event.eventId);
      this.lastOrder = { slot: event.slot, eventIndex: event.eventIndex };
      this.ignoredEventCount += 1;
      return "ignored";
    }

    const sourceTraderAddress = event.sourceTraderAddress ?? event.walletAddress;
    const key = [event.walletAddress, sourceTraderAddress, event.tokenMint!, event.quoteMint!].join(":");
    const existing = this.positions.get(key);
    const fee = event.feeQuoteAmount ?? 0;
    const tokenAmount = event.tokenAmount!;
    const quoteAmount = event.quoteAmount!;

    if (event.side === "buy") {
      const oldQuantity = existing?.quantity ?? 0;
      const oldCost = existing?.costBasisQuote ?? 0;
      const newCost = quoteAmount + fee;
      const quantity = oldQuantity + tokenAmount;
      const costBasisQuote = oldCost + newCost;
      this.positions.set(key, {
        walletAddress: event.walletAddress,
        sourceTraderAddress,
        tokenMint: event.tokenMint!,
        quoteMint: event.quoteMint!,
        quantity,
        averageCostQuote: costBasisQuote / quantity,
        costBasisQuote,
        realizedPnlQuote: existing?.realizedPnlQuote ?? 0,
        feesQuote: (existing?.feesQuote ?? 0) + fee,
        lastSlot: event.slot,
        lastEventIndex: event.eventIndex
      });
      this.feesQuote += fee;
    } else {
      if (!existing || tokenAmount > existing.quantity + 1e-12) {
        throw new Error("Sell exceeds reconstructed position; history is incomplete or event is invalid");
      }
      const averageCost = existing.averageCostQuote;
      const releasedCost = averageCost * tokenAmount;
      const realized = quoteAmount - releasedCost - fee;
      const remainingQuantity = Math.max(0, existing.quantity - tokenAmount);
      const remainingCost = remainingQuantity * averageCost;
      const updated: PositionLedgerEntry = {
        ...existing,
        quantity: remainingQuantity,
        averageCostQuote: remainingQuantity > 0 ? averageCost : 0,
        costBasisQuote: remainingCost,
        realizedPnlQuote: existing.realizedPnlQuote + realized,
        feesQuote: existing.feesQuote + fee,
        lastSlot: event.slot,
        lastEventIndex: event.eventIndex
      };
      this.positions.set(key, updated);
      this.realizedPnlQuote += realized;
      this.feesQuote += fee;
    }

    this.processed.add(event.eventId);
    this.lastOrder = { slot: event.slot, eventIndex: event.eventIndex };
    return "applied";
  }

  snapshot(): LedgerSnapshot {
    return {
      positions: [...this.positions.values()].map((p) => ({ ...p })),
      realizedPnlQuote: this.realizedPnlQuote,
      feesQuote: this.feesQuote,
      processedEventCount: this.processed.size,
      ignoredEventCount: this.ignoredEventCount
    };
  }
}
