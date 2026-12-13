import { normalizeHeliusTransaction, NATIVE_SOL_MINT, WRAPPED_SOL_MINT, type HeliusTransactionLike } from "../providers/helius/normalize-transaction.js";
import { convertNetworkFeeLamportsToQuote, type HistoricalUsdPriceProvider } from "../ingestion/fee-conversion.js";
import { D1EventStore, type D1Binding } from "../storage/d1-event-store.js";
import type { WalletActivityEvent } from "../ingestion/events.js";

interface D1QueryStatement {
  bind(...values: unknown[]): D1QueryStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{results?: T[]}>;
  run(): Promise<{meta?: {changes?: number}}> ;
}
export interface D1QueryBinding extends D1Binding {
  prepare(sql: string): D1QueryStatement;
}
interface WatchRow { wallet_address: string }
interface CheckpointRow {
  window_start: number;
  window_end: number;
  pagination_token: string | null;
  completed: number;
}
export interface WatchlistBackfillResult {
  walletsScanned: number;
  pagesScanned: number;
  transactionsSeen: number;
  normalizedEvents: number;
  acceptedTrades: number;
  completeWallets: number;
  completedWallets: string[];
  errors: Array<{walletAddress: string; error: string}>;
}

/**
 * Operator-triggered bounded backfill. Every page is persisted before its cursor
 * is advanced. Replays are safe because ingestion_events.event_id is unique.
 */
export async function runWatchlistBackfill(
  db: D1QueryBinding,
  apiKey: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxPagesPerWallet = 2,
  historicalPriceProvider?: HistoricalUsdPriceProvider,
  maxWallets = 25,
): Promise<WatchlistBackfillResult> {
  if (!apiKey.trim()) throw new Error("HELIUS_API_KEY is not configured");
  if (!Number.isInteger(maxPagesPerWallet) || maxPagesPerWallet < 1 || maxPagesPerWallet > 10) {
    throw new RangeError("maxPagesPerWallet must be between 1 and 10");
  }
  if (!Number.isInteger(maxWallets) || maxWallets < 1 || maxWallets > 25) {
    throw new RangeError("maxWallets must be between 1 and 25");
  }
  const wallets = (await db.prepare(
    "SELECT w.wallet_address FROM wallet_watchlist w LEFT JOIN (SELECT wallet_address,MAX(window_end) AS latest_window_end,MAX(CASE WHEN completed=0 THEN 1 ELSE 0 END) AS has_incomplete FROM ingestion_checkpoints WHERE provider='helius' GROUP BY wallet_address) c ON c.wallet_address=w.wallet_address WHERE w.status IN ('active','paused','rejected') ORDER BY CASE WHEN c.has_incomplete=1 THEN 0 WHEN c.wallet_address IS NULL THEN 1 ELSE 2 END,COALESCE(c.latest_window_end,0),w.added_at LIMIT 25"
  ).bind(maxWallets).all<WatchRow>()).results ?? [];
  const store = new D1EventStore(db);
  const historicalPriceCache = new Map<string, Promise<number>>();
  const quoteMints = new Set(["So11111111111111111111111111111111111111112", NATIVE_SOL_MINT, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);
  const result: WatchlistBackfillResult = {
    walletsScanned: wallets.length, pagesScanned: 0, transactionsSeen: 0,
    normalizedEvents: 0, acceptedTrades: 0, completeWallets: 0, completedWallets: [], errors: []
  };


  for (const wallet of wallets) {
    try {
      const checkpoint = await db.prepare(
        "SELECT window_start,window_end,pagination_token,completed FROM ingestion_checkpoints WHERE wallet_address=? AND provider='helius' ORDER BY updated_at DESC LIMIT 1"
      ).bind(wallet.wallet_address).first<CheckpointRow>();
      const windowStart = checkpoint && checkpoint.completed === 0 ? checkpoint.window_start : checkpoint?.window_end ?? Math.max(1, nowSeconds - 5 * 24 * 60 * 60);
      const windowEnd = checkpoint && checkpoint.completed === 0 ? checkpoint.window_end : nowSeconds;
      if (windowStart >= windowEnd) continue;
      let cursor = checkpoint && checkpoint.completed === 0 ? checkpoint.pagination_token : null;
      let completed = false;

      for (let pageNumber = 0; pageNumber < maxPagesPerWallet; pageNumber += 1) {
        const response = await fetchWithRetry(apiKey, {
          address: wallet.wallet_address,
          time: { gte: windowStart, lte: windowEnd },
          sortOrder: "asc",
          limit: 100,
          ...(cursor ? { paginationToken: cursor } : {})
        });
        result.pagesScanned += 1;
        result.transactionsSeen += response.data.length;

        let pageHadFeeConversionError = false;
        let walletIntegrityReason: string | null = null;
        const pageEvents: WalletActivityEvent[] = [];
        const acceptedEventIds = new Set<string>();
        for (const raw of response.data) {
          if (typeof raw !== "object" || raw === null) continue;
          let normalized = normalizeHeliusTransaction(raw as HeliusTransactionLike, {
            walletAddress: wallet.wallet_address,
            quoteMints,
            feeToQuote: (tx, quoteMint) => {
              const feeLamports = Number(tx.fee);
              if (!Number.isFinite(feeLamports) || feeLamports < 0) return undefined;
              const feeSol = feeLamports / 1_000_000_000;
              if (quoteMint === WRAPPED_SOL_MINT || quoteMint === NATIVE_SOL_MINT) return feeSol;
              // A provisional zero is replaced below with a historical SOL/quote conversion.
              return 0;
            }
          });
          if (normalized.acceptedAsTrade && normalized.event?.quoteMint && normalized.event.quoteMint !== WRAPPED_SOL_MINT && normalized.event.quoteMint !== NATIVE_SOL_MINT) {
            const parsed = (raw as HeliusTransactionLike).parsed;
            const feeLamports = Number((raw as HeliusTransactionLike).fee ?? parsed?.fee);
            try {
              const feeQuoteAmount = await convertNetworkFeeLamportsToQuote(
                feeLamports,
                normalized.event.quoteMint,
                normalized.event.blockTime,
                historicalPriceProvider,
                historicalPriceCache
              );
              if (feeQuoteAmount === undefined) throw new Error("Historical network-fee conversion is unavailable");
              normalized = {...normalized,event:{...normalized.event,feeQuoteAmount},reason:"unambiguous_swap_balance_deltas_with_historical_fee_conversion"};
            } catch (feeError) {
              const trade = normalized.event;
              const message = "historical_fee_conversion_failed: " + (feeError instanceof Error ? feeError.message : "unknown fee conversion error");
              normalized = {
                event: {
                  eventId: trade.eventId, signature: trade.signature, slot: trade.slot, eventIndex: trade.eventIndex,
                  blockTime: trade.blockTime, walletAddress: trade.walletAddress, classification: "unknown",
                  ...(trade.affectedMints ? {affectedMints: trade.affectedMints} : {})
                },
                acceptedAsTrade: false,
                reason: message
              };
            }
          }
          if (normalized.reason.startsWith("historical_fee_conversion_failed")) {
            pageHadFeeConversionError = true;
            if(result.errors.length<10)result.errors.push({walletAddress:wallet.wallet_address,error:normalized.reason});
            walletIntegrityReason=walletIntegrityReason??normalized.reason;
            continue;
          }
          if (!normalized.event) {
            if(result.errors.length<10)result.errors.push({walletAddress:wallet.wallet_address,error:normalized.reason});
            walletIntegrityReason=walletIntegrityReason??normalized.reason;
            continue;
          }
          pageEvents.push(normalized.event);
          if(normalized.acceptedAsTrade)acceptedEventIds.add(normalized.event.eventId);
        }

        if(walletIntegrityReason){
          await db.prepare("INSERT INTO wallet_history_integrity(wallet_address,status,reason,updated_at) VALUES(?,'incomplete',?,datetime('now')) ON CONFLICT(wallet_address) DO UPDATE SET status='incomplete',reason=excluded.reason,updated_at=datetime('now')")
            .bind(wallet.wallet_address,walletIntegrityReason).run();
        }
        // Do not save or advance past a swap whose network fee could not be converted.
        // The entire page is replayed on the next cycle after historical pricing recovers.
        if (pageHadFeeConversionError) break;
        const savedPage=await store.saveEvents("helius",pageEvents);
        result.normalizedEvents+=savedPage.inserted;
        result.acceptedTrades+=savedPage.insertedEvents.filter(event=>acceptedEventIds.has(event.eventId)).length;
        cursor = response.paginationToken ?? null;
        completed = cursor === null;
        await store.saveCheckpoint(wallet.wallet_address, "helius", windowStart, windowEnd, {
          paginationToken: cursor,
          pagesCompleted: pageNumber + 1,
          transactionsSeen: response.data.length,
          tradesAccepted: result.acceptedTrades,
          ignored: 0,
          complete: completed
        });
        if (completed) break;
      }
      if (completed) {
        const integrity = await db.prepare("SELECT reason FROM wallet_history_integrity WHERE wallet_address=?")
          .bind(wallet.wallet_address).first<{reason:string}>();
        if (integrity?.reason.startsWith("historical_fee_conversion_failed")) {
          await db.prepare("DELETE FROM wallet_history_integrity WHERE wallet_address=?").bind(wallet.wallet_address).run();
        }
        result.completeWallets += 1;
        result.completedWallets.push(wallet.wallet_address);
      }
    } catch (error) {
      result.errors.push({
        walletAddress: wallet.wallet_address,
        error: error instanceof Error ? error.message : "Unknown ingestion error"
      });
    }
  }
  return result;
}

interface HeliusPage { data: unknown[]; paginationToken?: string | null }
async function fetchWithRetry(apiKey: string, body: Record<string, unknown>): Promise<HeliusPage> {
  let lastError = "Helius request failed";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch("https://mainnet.helius-rpc.com/v1/parsed-events/transaction-history?api-key=" + encodeURIComponent(apiKey), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      if (response.ok) {
        const payload = await response.json() as unknown;
        if (typeof payload !== "object" || payload === null || !("data" in payload) || !Array.isArray((payload as {data:unknown}).data)) {
          throw new Error("Helius response shape is invalid");
        }
        return payload as HeliusPage;
      }
      lastError = "Helius returned HTTP " + response.status;
      if (![429,500,502,503,504].includes(response.status)) throw new Error(lastError);
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
      if (attempt === 2 || !/fetch|network|HTTP (429|500|502|503|504)/i.test(lastError)) throw new Error(lastError);
    }
    await new Promise(resolve => setTimeout(resolve, 300 * (2 ** attempt)));
  }
  throw new Error(lastError);
}
