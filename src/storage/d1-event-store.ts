import type { WalletActivityEvent } from "../ingestion/events.js";
import type { BackfillCheckpoint } from "../ingestion/helius-backfill.js";

export interface D1RunResult { meta?: { changes?: number } }
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  run(): Promise<D1RunResult>;
}
export interface D1Binding {
  prepare(sql: string): D1PreparedStatement;
}

/** Durable event sink and checkpoint adapter for the Worker D1 binding. */
export class D1EventStore {
  constructor(private readonly db: D1Binding) {}

  async saveEvent(provider: string, event: WalletActivityEvent): Promise<"inserted" | "duplicate"> {
    const result = await this.db.prepare(
      "INSERT OR IGNORE INTO ingestion_events(event_id,provider,signature,slot,event_index,classification,payload_json,processed,wallet_address) VALUES(?,?,?,?,?,?,?,0,?)"
    ).bind(
      event.eventId, provider, event.signature, event.slot, event.eventIndex,
      event.classification, JSON.stringify(event), event.walletAddress
    ).run();
    await this.db.prepare("UPDATE ingestion_events SET wallet_address=? WHERE event_id=? AND wallet_address IS NULL")
      .bind(event.walletAddress,event.eventId).run();
    return (result.meta?.changes ?? 0) > 0 ? "inserted" : "duplicate";
  }

  async saveCheckpoint(
    walletAddress: string,
    provider: string,
    windowStart: number,
    windowEnd: number,
    checkpoint: BackfillCheckpoint
  ): Promise<void> {
    await this.db.prepare(
      "INSERT INTO ingestion_checkpoints(wallet_address,provider,window_start,window_end,pagination_token,last_slot,last_event_index,completed,updated_at) VALUES(?,?,?,?,?,NULL,NULL,?,datetime('now')) ON CONFLICT(wallet_address,provider,window_start,window_end) DO UPDATE SET pagination_token=excluded.pagination_token,completed=excluded.completed,updated_at=datetime('now')"
    ).bind(
      walletAddress, provider, windowStart, windowEnd,
      checkpoint.paginationToken, checkpoint.complete ? 1 : 0
    ).run();
  }
}
