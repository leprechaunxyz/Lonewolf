export type ActivityClassification =
  | "swap_trade"
  | "transfer"
  | "liquidity"
  | "airdrop"
  | "staking"
  | "unknown";

export type TradeSide = "buy" | "sell";

/**
 * Canonical event emitted by a provider adapter after transaction-level parsing.
 * Only swap_trade events with a side and quote amounts affect the position ledger.
 * Raw transaction parsing is deliberately kept outside this provider-neutral contract.
 */
export interface WalletActivityEvent {
  eventId: string;
  signature: string;
  slot: number;
  eventIndex: number;
  blockTime: number;
  walletAddress: string;
  classification: ActivityClassification;
  tokenMint?: string;
  side?: TradeSide;
  tokenAmount?: number;
  quoteMint?: string;
  quoteAmount?: number;
  feeQuoteAmount?: number;
  sourceTraderAddress?: string;
  /** Token mints touched by non-swap activity; these invalidate simple swap-only cost basis. */
  affectedMints?: string[];
}

export function validateWalletActivityEvent(event: WalletActivityEvent): void {
  for (const [key, value] of Object.entries({
    eventId: event.eventId,
    signature: event.signature,
    walletAddress: event.walletAddress
  })) {
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new TypeError(key + " must be a non-empty string");
    }
  }
  for (const [key, value] of Object.entries({
    slot: event.slot,
    eventIndex: event.eventIndex,
    blockTime: event.blockTime
  })) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(key + " must be a non-negative integer");
  }
  if (event.classification === "swap_trade") {
    if (!event.side || !event.tokenMint || !event.quoteMint) {
      throw new TypeError("swap_trade requires side, tokenMint, and quoteMint");
    }
    assertPositive(event.tokenAmount, "tokenAmount");
    assertPositive(event.quoteAmount, "quoteAmount");
    if (event.feeQuoteAmount === undefined) throw new TypeError("swap_trade requires feeQuoteAmount, explicitly zero when no fee applies");
    assertNonNegative(event.feeQuoteAmount, "feeQuoteAmount");
  }
}

function assertPositive(value: number | undefined, name: string): void {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(name + " must be finite and greater than zero");
  }
}
function assertNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(name + " must be finite and non-negative");
}
