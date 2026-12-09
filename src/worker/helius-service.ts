import { normalizeHeliusTransaction, NATIVE_SOL_MINT, WRAPPED_SOL_MINT, type HeliusTransactionLike } from "../providers/helius/normalize-transaction.js";
import { D1EventStore, type D1Binding } from "../storage/d1-event-store.js";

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
): Promise<WatchlistBackfillResult> {
  if (!apiKey.trim()) throw new Error("HELIUS_API_KEY is not configured");
  if (!Number.isInteger(maxPagesPerWallet) || maxPagesPerWallet < 1 || maxPagesPerWallet > 10) {
    throw new RangeError("maxPagesPerWallet must be between 1 and 10");
  }
  const wallets = (await db.prepare(
    "SELECT w.wallet_address FROM wallet_watchlist w LEFT JOIN (SELECT wallet_address,MAX(window_end) AS latest_window_end,MAX(CASE WHEN completed=0 THEN 1 ELSE 0 END) AS has_incomplete FROM ingestion_checkpoints WHERE provider='helius' GROUP BY wallet_address) c ON c.wallet_address=w.wallet_address WHERE w.status IN ('active','paused','rejected') ORDER BY CASE WHEN c.wallet_address IS NULL THEN 0 WHEN c.has_incomplete=1 THEN 1 ELSE 2 END,COALESCE(c.latest_window_end,0),w.added_at LIMIT 100"
  ).all<WatchRow>()).results ?? [];
  const store = new D1EventStore(db);
  const result: WatchlistBackfillResult = {
    walletsScanned: wallets.length, pagesScanned: 0, transactionsSeen: 0,
    normalizedEvents: 0, acceptedTrades: 0, completeWallets: 0, completedWallets: [], errors: []
  };


  for (const wallet of wallets) {
    try {
      const checkpoint = await db.prepare(
        "SELECT window_start,window_end,pagination_token,completed FROM ingestion_checkpoints WHERE wallet_address=? AND provider='helius' ORDER BY updated_at DESC LIMIT 1"
      ).bind(wallet.wallet_address).first<CheckpointRow>();
      const windowStart = checkpoint && checkpoint.completed === 0 ? checkpoint.window_start : checkpoint?.window_end ?? 0;
      const windowEnd = checkpoint && checkpoint.completed === 0 ? checkpoint.window_end : nowSeconds;
      if (windowStart >= windowEnd) continue;
      let cursor = checkpoint && checkpoint.completed === 0 ? checkpoint.pagination_token : null;
      let completed = false;

      for (let pageNumber = 0; pageNumber < maxPagesPerWallet; pageNumber += 1) {
        const response = await fetchWithRetry(apiKey, {
          address: wallet.wallet_address,
          blockTimeGte: windowStart,
          blockTimeLte: windowEnd,
          sortOrder: "asc",
          status: "succeeded",
          limit: 100,
          ...(cursor ? { paginationToken: cursor } : {}),
          tokenAccounts: "balanceChanged"
        });
        result.pagesScanned += 1;
        result.transactionsSeen += response.data.length;

        for (const raw of response.data) {
          if (typeof raw !== "object" || raw === null) continue;
          const normalized = normalizeHeliusTransaction(raw as HeliusTransactionLike, {
            walletAddress: wallet.wallet_address,
            quoteMints: new Set(["So11111111111111111111111111111111111111112", NATIVE_SOL_MINT, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]),
            feeToQuote: (tx, quoteMint) => {
              const feeLamports = Number(tx.fee);
              if (!Number.isFinite(feeLamports) || feeLamports < 0) return undefined;
              const feeSol = feeLamports / 1_000_000_000;
              if (quoteMint === WRAPPED_SOL_MINT || quoteMint === NATIVE_SOL_MINT) return feeSol;
              return undefined;
            }
          });
          if (!normalized.event) {
            result.errors.push({walletAddress:wallet.wallet_address,error:normalized.reason});
            await db.prepare("INSERT INTO wallet_history_integrity(wallet_address,status,reason,updated_at) VALUES(?,'incomplete',?,datetime('now')) ON CONFLICT(wallet_address) DO UPDATE SET status='incomplete',reason=excluded.reason,updated_at=datetime('now')")
              .bind(wallet.wallet_address,normalized.reason).run();
            continue;
          }
          const saved = await store.saveEvent("helius", normalized.event);
          if (saved === "inserted") result.normalizedEvents += 1;
          if (normalized.acceptedAsTrade && saved === "inserted") result.acceptedTrades += 1;
        }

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
