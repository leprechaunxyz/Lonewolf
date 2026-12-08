import type { WalletActivityEvent } from "../../ingestion/events.js";

export const NATIVE_SOL_MINT = "So11111111111111111111111111111111111111111";
export const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";

export interface HeliusTransactionLike {
  signature?: string;
  parserStatus?: string;
  parsed?: HeliusTransactionLike;
  slot?: number;
  blockTime?: number;
  transactionIndex?: number;
  summary?: { type?: string; parsedData?: Record<string, unknown> };
  tokenTransfers?: Array<{
    fromUserAccount?: string;
    toUserAccount?: string;
    mint?: string;
    tokenAmount?: number;
  }>;
  nativeTransfers?: Array<{
    fromUserAccount?: string;
    toUserAccount?: string;
    amount?: number;
  }>;
  fee?: number;
}

export interface HeliusNormalizationOptions {
  walletAddress: string;
  quoteMints: Set<string>;
  /** Must convert transaction network/priority fees into the trade's quote mint. */
  feeToQuote: (transaction: HeliusTransactionLike, quoteMint: string) => number | undefined;
}

export type HeliusNormalizationResult =
  | { event: WalletActivityEvent; acceptedAsTrade: boolean; reason: string }
  | { event: null; acceptedAsTrade: false; reason: string };

/**
 * Conservative adapter: only emits a swap when exactly one non-quote asset
 * and one quote asset have unambiguous net balance changes for the watched wallet.
 * It does not guess token decimals, infer transfers as trades, or invent fee values.
 */
export function normalizeHeliusTransaction(
  tx: HeliusTransactionLike,
  options: HeliusNormalizationOptions
): HeliusNormalizationResult {
  const raw = tx;
  const parsed = raw.parsed && typeof raw.parsed === "object" ? raw.parsed : raw;
  if (raw.parserStatus && raw.parserStatus.toUpperCase() !== "OK" && raw.parserStatus.toLowerCase() !== "success" && raw.parserStatus.toLowerCase() !== "parsed") {
    return { event: null, acceptedAsTrade: false, reason: "helius_parser_status_" + raw.parserStatus };
  }
  const signature = raw.signature ?? parsed.signature;
  const slot = raw.slot ?? parsed.slot;
  const blockTime = raw.blockTime ?? parsed.blockTime;
  const transactionIndex = raw.transactionIndex ?? parsed.transactionIndex;
  const normalized = {
    ...parsed,
    ...(signature === undefined ? {} : { signature }),
    ...(slot === undefined ? {} : { slot }),
    ...(blockTime === undefined ? {} : { blockTime }),
    ...(transactionIndex === undefined ? {} : { transactionIndex })
  } satisfies HeliusTransactionLike;
  if (!signature || !Number.isSafeInteger(slot) || !Number.isSafeInteger(blockTime)) {
    return { event: null, acceptedAsTrade: false, reason: "missing_transaction_identity_or_time" };
  }
  const eventIndex = Number.isSafeInteger(transactionIndex) ? transactionIndex! : 0;
  const type = String(normalized.summary?.type ?? "").toLowerCase();
  const affectedMints = [...new Set((normalized.tokenTransfers ?? []).filter(t => t.mint && (t.fromUserAccount === options.walletAddress || t.toUserAccount === options.walletAddress)).map(t => t.mint!))];
  const eventBase = {
    eventId: signature + ":" + eventIndex,
    signature,
    slot: slot!,
    eventIndex,
    blockTime: blockTime!,
    walletAddress: options.walletAddress
  };

  if (type !== "swap") {
    const classification = type.includes("transfer") ? "transfer"
      : type.includes("liquidity") ? "liquidity"
      : type.includes("airdrop") ? "airdrop"
      : type.includes("stake") ? "staking"
      : "unknown";
    return {
      event: { ...eventBase, classification, affectedMints },
      acceptedAsTrade: false,
      reason: "transaction_is_not_a_parsed_swap"
    };
  }

  const deltas = new Map<string, number>();
  for (const transfer of normalized.tokenTransfers ?? []) {
    if (!transfer.mint || !Number.isFinite(transfer.tokenAmount) || transfer.tokenAmount! <= 0) continue;
    const direction = transfer.toUserAccount === options.walletAddress ? 1
      : transfer.fromUserAccount === options.walletAddress ? -1 : 0;
    if (direction !== 0) deltas.set(transfer.mint, (deltas.get(transfer.mint) ?? 0) + direction * transfer.tokenAmount!);
  }
  for (const transfer of normalized.nativeTransfers ?? []) {
    if (!Number.isFinite(transfer.amount) || transfer.amount! <= 0) continue;
    const direction = transfer.toUserAccount === options.walletAddress ? 1
      : transfer.fromUserAccount === options.walletAddress ? -1 : 0;
    if (direction !== 0) deltas.set(NATIVE_SOL_MINT, (deltas.get(NATIVE_SOL_MINT) ?? 0) + direction * transfer.amount! / 1_000_000_000);
  }

  const changed = [...deltas.entries()].filter(([, amount]) => Math.abs(amount) > 1e-12);
  const quoteChanges = changed.filter(([mint]) => options.quoteMints.has(mint));
  const assetChanges = changed.filter(([mint]) => !options.quoteMints.has(mint));
  if (quoteChanges.length !== 1 || assetChanges.length !== 1) {
    return {
      event: { ...eventBase, classification: "unknown", affectedMints },
      acceptedAsTrade: false,
      reason: "ambiguous_wallet_balance_deltas"
    };
  }
  const [quoteMint, quoteDelta] = quoteChanges[0]!;
  const [tokenMint, tokenDelta] = assetChanges[0]!;
  if (Math.sign(quoteDelta) === Math.sign(tokenDelta)) {
    return {
      event: { ...eventBase, classification: "unknown" },
      acceptedAsTrade: false,
      reason: "inconsistent_swap_balance_directions"
    };
  }
  const side = tokenDelta > 0 ? "buy" : "sell";
  const feeQuoteAmount = options.feeToQuote(normalized, quoteMint);
  if (feeQuoteAmount === undefined || !Number.isFinite(feeQuoteAmount) || feeQuoteAmount < 0) {
    return {
      event: { ...eventBase, classification: "unknown" },
      acceptedAsTrade: false,
      reason: "network_fee_not_converted_to_quote_asset"
    };
  }
  return {
    event: {
      ...eventBase,
      classification: "swap_trade",
      side,
      tokenMint,
      tokenAmount: Math.abs(tokenDelta),
      quoteMint,
      quoteAmount: Math.abs(quoteDelta),
      feeQuoteAmount,
      sourceTraderAddress: options.walletAddress
    },
    acceptedAsTrade: true,
    reason: "unambiguous_swap_balance_deltas"
  };
}
