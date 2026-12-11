import type { WalletActivityEvent } from "../../ingestion/events.js";

export const NATIVE_SOL_MINT = "So11111111111111111111111111111111111111111";
export const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";

export interface HeliusTransactionLike {
  signature?: string;
  parserStatus?: string;
  parsed?: HeliusTransactionLike;
  slot?: number;
  blockTime?: number;
  timestamp?: number;
  transactionIndex?: number;
  transactionIdx?: number;
  summary?: { type?: string; parsedData?: Record<string, unknown> };
  tokenTransfers?: Array<{
    fromUserAccount?: string;
    toUserAccount?: string;
    from?: string;
    to?: string;
    mint?: string;
    tokenAmount?: number;
    uiAmount?: number;
    amount?: number | string;
    rawTokenAmount?: number | string;
    decimals?: number;
  }>;
  nativeTransfers?: Array<{
    fromUserAccount?: string;
    toUserAccount?: string;
    from?: string;
    to?: string;
    amount?: number | string;
  }>;
  fee?: number | string;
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
  const blockTime = raw.blockTime ?? parsed.blockTime ?? raw.timestamp ?? parsed.timestamp;
  const transactionIndex = raw.transactionIndex ?? parsed.transactionIndex ?? raw.transactionIdx ?? parsed.transactionIdx;
  const rawFee = raw.fee ?? parsed.fee;
  const fee = rawFee === undefined ? undefined : Number(rawFee);
  const normalized = {
    ...parsed,
    ...(signature === undefined ? {} : { signature }),
    ...(slot === undefined ? {} : { slot }),
    ...(blockTime === undefined ? {} : { blockTime }),
    ...(transactionIndex === undefined ? {} : { transactionIndex }),
    ...(fee === undefined ? {} : { fee })
  } satisfies HeliusTransactionLike;
  if (!signature || !Number.isSafeInteger(slot) || !Number.isSafeInteger(blockTime)) {
    return { event: null, acceptedAsTrade: false, reason: "missing_transaction_identity_or_time" };
  }
  const eventIndex = Number.isSafeInteger(transactionIndex) ? transactionIndex! : 0;
  const type = String(normalized.summary?.type ?? "").toLowerCase();
  const affectedMints = [...new Set((normalized.tokenTransfers ?? []).filter(t => t.mint && ((t.fromUserAccount ?? t.from) === options.walletAddress || (t.toUserAccount ?? t.to) === options.walletAddress)).map(t => t.mint!))];
  const eventBase = {
    eventId: signature + ":" + eventIndex + ":" + options.walletAddress,
    signature,
    slot: slot!,
    eventIndex,
    blockTime: blockTime!,
    walletAddress: options.walletAddress
  };

  if (type === "swap") {
    const parsedSwap = getParsedSwapAmounts(normalized, options.walletAddress, options.quoteMints);
    if (parsedSwap) {
      const feeQuoteAmount = options.feeToQuote(normalized, parsedSwap.quoteMint);
      if (feeQuoteAmount === undefined || !Number.isFinite(feeQuoteAmount) || feeQuoteAmount < 0) {
        return {event:{...eventBase,classification:"unknown",affectedMints},acceptedAsTrade:false,reason:"network_fee_not_converted_to_quote_asset"};
      }
      return {
        event:{...eventBase,classification:"swap_trade",side:parsedSwap.side,tokenMint:parsedSwap.tokenMint,tokenAmount:parsedSwap.tokenAmount,quoteMint:parsedSwap.quoteMint,quoteAmount:parsedSwap.quoteAmount,feeQuoteAmount,sourceTraderAddress:options.walletAddress},
        acceptedAsTrade:true,
        reason:"parsed_swap_mints_with_wallet_balance_deltas"
      };
    }
  }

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
    const amount = getTokenTransferUiAmount(transfer);
    if (!transfer.mint || amount === undefined || amount <= 0) continue;
    const to = transfer.toUserAccount ?? transfer.to;
    const from = transfer.fromUserAccount ?? transfer.from;
    const direction = to === options.walletAddress ? 1 : from === options.walletAddress ? -1 : 0;
    if (direction !== 0) deltas.set(transfer.mint, (deltas.get(transfer.mint) ?? 0) + direction * amount);
  }
  for (const transfer of normalized.nativeTransfers ?? []) {
    const amount = Number(transfer.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const to = transfer.toUserAccount ?? transfer.to;
    const from = transfer.fromUserAccount ?? transfer.from;
    const direction = to === options.walletAddress ? 1 : from === options.walletAddress ? -1 : 0;
    if (direction !== 0) deltas.set(NATIVE_SOL_MINT, (deltas.get(NATIVE_SOL_MINT) ?? 0) + direction * amount / 1_000_000_000);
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
      event: { ...eventBase, classification: "unknown", affectedMints },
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

function getTokenTransferUiAmount(transfer: NonNullable<HeliusTransactionLike["tokenTransfers"]>[number]): number | undefined {
  if (typeof transfer.tokenAmount === "number" && Number.isFinite(transfer.tokenAmount)) return transfer.tokenAmount;
  if (typeof transfer.uiAmount === "number" && Number.isFinite(transfer.uiAmount)) return transfer.uiAmount;
  const rawValue=transfer.rawTokenAmount??transfer.amount;
  if (rawValue !== undefined && Number.isInteger(transfer.decimals) && transfer.decimals! >= 0 && transfer.decimals! <= 18) {
    const rawAmount = Number(rawValue);
    if (Number.isFinite(rawAmount)) return rawAmount / 10 ** transfer.decimals!;
  }
  return undefined;
}


function getParsedSwapAmounts(
  tx:HeliusTransactionLike,
  walletAddress:string,
  quoteMints:Set<string>
):{side:"buy"|"sell";tokenMint:string;tokenAmount:number;quoteMint:string;quoteAmount:number}|null{
  const data=tx.summary?.parsedData;
  if(!data)return null;
  const inputMint=String(data.input_mint??data.inputMint??"");
  const outputMint=String(data.output_mint??data.outputMint??"");
  if(!inputMint||!outputMint)return null;
  const inputIsQuote=quoteMints.has(inputMint);
  const outputIsQuote=quoteMints.has(outputMint);
  if(inputIsQuote===outputIsQuote)return null;
  const inputDelta=getWalletDeltaForMint(tx,walletAddress,inputMint);
  const outputDelta=getWalletDeltaForMint(tx,walletAddress,outputMint);
  if(inputDelta===undefined||outputDelta===undefined||Math.abs(inputDelta)<1e-12||Math.abs(outputDelta)<1e-12)return null;
  if(inputDelta>=0||outputDelta<=0)return null;
  if(inputIsQuote){
    return {side:"buy",quoteMint:inputMint,quoteAmount:Math.abs(inputDelta),tokenMint:outputMint,tokenAmount:Math.abs(outputDelta)};
  }
  return {side:"sell",tokenMint:inputMint,tokenAmount:Math.abs(inputDelta),quoteMint:outputMint,quoteAmount:Math.abs(outputDelta)};
}

function getWalletDeltaForMint(tx:HeliusTransactionLike,walletAddress:string,mint:string):number|undefined{
  let delta=0;
  let found=false;
  if(mint===NATIVE_SOL_MINT){
    for(const transfer of tx.nativeTransfers??[]){
      const amount=Number(transfer.amount);
      if(!Number.isFinite(amount)||amount<=0)continue;
      const to=transfer.toUserAccount??transfer.to;
      const from=transfer.fromUserAccount??transfer.from;
      if(to===walletAddress){delta+=amount/1_000_000_000;found=true;}
      if(from===walletAddress){delta-=amount/1_000_000_000;found=true;}
    }
  }else{
    for(const transfer of tx.tokenTransfers??[]){
      if(transfer.mint!==mint)continue;
      const amount=getTokenTransferUiAmount(transfer);
      if(amount===undefined||amount<=0)continue;
      const to=transfer.toUserAccount??transfer.to;
      const from=transfer.fromUserAccount??transfer.from;
      if(to===walletAddress){delta+=amount;found=true;}
      if(from===walletAddress){delta-=amount;found=true;}
    }
  }
  return found?delta:undefined;
}
