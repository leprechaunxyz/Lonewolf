import type { WalletActivityEvent } from "./events.js";
import { HeliusParsedEventsClient } from "../providers/helius/parsed-events-client.js";
import {
  normalizeHeliusTransaction,
  type HeliusNormalizationOptions,
  type HeliusTransactionLike
} from "../providers/helius/normalize-transaction.js";

export interface BackfillCheckpoint {
  paginationToken: string | null;
  pagesCompleted: number;
  transactionsSeen: number;
  tradesAccepted: number;
  ignored: number;
  complete: boolean;
}

export interface HeliusBackfillOptions extends HeliusNormalizationOptions {
  address: string;
  fromUnixSeconds: number;
  toUnixSeconds: number;
  pageSize?: number;
  startingPaginationToken?: string | null;
  maxPagesPerRun?: number;
  onEvent: (event: WalletActivityEvent) => Promise<void>;
  saveCheckpoint: (checkpoint: BackfillCheckpoint) => Promise<void>;
}

export async function runHeliusBackfill(
  client: HeliusParsedEventsClient,
  options: HeliusBackfillOptions
): Promise<BackfillCheckpoint> {
  if (!Number.isSafeInteger(options.fromUnixSeconds) || !Number.isSafeInteger(options.toUnixSeconds) ||
      options.fromUnixSeconds >= options.toUnixSeconds) {
    throw new RangeError("Backfill time range must be valid Unix seconds with start before end");
  }
  const maxPages = options.maxPagesPerRun ?? 20;
  if (!Number.isInteger(maxPages) || maxPages < 1) throw new RangeError("maxPagesPerRun must be positive");
  let paginationToken = options.startingPaginationToken ?? null;
  const checkpoint: BackfillCheckpoint = {
    paginationToken, pagesCompleted: 0, transactionsSeen: 0,
    tradesAccepted: 0, ignored: 0, complete: false
  };

  while (checkpoint.pagesCompleted < maxPages) {
    const page = await client.getTransactionHistory({
      address: options.address,
      blockTimeGte: options.fromUnixSeconds,
      blockTimeLte: options.toUnixSeconds,
      sortOrder: "asc",
      status: "succeeded",
      limit: options.pageSize ?? 100,
      ...(paginationToken ? { paginationToken } : {}),
      tokenAccounts: "balanceChanged"
    });
    for (const raw of page.data) {
      checkpoint.transactionsSeen += 1;
      if (typeof raw !== "object" || raw === null) {
        checkpoint.ignored += 1;
        continue;
      }
      const normalized = normalizeHeliusTransaction(raw as HeliusTransactionLike, options);
      if (!normalized.event) {
        checkpoint.ignored += 1;
        continue;
      }
      await options.onEvent(normalized.event);
      if (normalized.acceptedAsTrade) checkpoint.tradesAccepted += 1;
      else checkpoint.ignored += 1;
    }
    checkpoint.pagesCompleted += 1;
    paginationToken = page.paginationToken ?? null;
    checkpoint.paginationToken = paginationToken;
    checkpoint.complete = paginationToken === null;
    await options.saveCheckpoint({ ...checkpoint });
    if (checkpoint.complete) break;
  }
  return checkpoint;
}
