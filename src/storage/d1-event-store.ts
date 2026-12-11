import type { WalletActivityEvent } from "../ingestion/events.js";
import type { BackfillCheckpoint } from "../ingestion/helius-backfill.js";

export interface D1RunResult { meta?: { changes?: number } }
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  run(): Promise<D1RunResult>;
}
export interface D1Binding {
  prepare(sql: string): D1PreparedStatement;
  batch?(statements:D1PreparedStatement[]):Promise<D1RunResult[]>;
}

/** Durable event sink and checkpoint adapter for the Worker D1 binding. */
export class D1EventStore {
  constructor(private readonly db: D1Binding) {}

  async saveEvent(provider: string, event: WalletActivityEvent): Promise<"inserted" | "duplicate"> {
    const result=await this.saveEvents(provider,[event]);
    return result.inserted===1?"inserted":"duplicate";
  }

  async saveEvents(provider:string,events:WalletActivityEvent[]):Promise<{inserted:number;duplicates:number;insertedEvents:WalletActivityEvent[]}>{
    let inserted=0;
    let duplicates=0;
    const insertedEvents:WalletActivityEvent[]=[];
    const insertSql="INSERT INTO ingestion_events(event_id,provider,signature,slot,event_index,classification,payload_json,processed,wallet_address) VALUES(?,?,?,?,?,?,?,0,?) ON CONFLICT(event_id) DO UPDATE SET classification=excluded.classification,payload_json=excluded.payload_json,processed=0,wallet_address=COALESCE(ingestion_events.wallet_address,excluded.wallet_address) WHERE (ingestion_events.classification IN ('unknown','transfer') AND excluded.classification='swap_trade') OR (ingestion_events.classification='swap_trade' AND excluded.classification='swap_trade' AND ingestion_events.payload_json!=excluded.payload_json)";
    const updateSql="UPDATE ingestion_events SET wallet_address=? WHERE event_id=? AND wallet_address IS NULL";
    for(let offset=0;offset<events.length;offset+=50){
      const chunk=events.slice(offset,offset+50);
      if(this.db.batch){
        const statements:D1PreparedStatement[]=[];
        for(const event of chunk){
          statements.push(this.db.prepare(insertSql).bind(event.eventId,provider,event.signature,event.slot,event.eventIndex,event.classification,JSON.stringify(event),event.walletAddress));
          statements.push(this.db.prepare(updateSql).bind(event.walletAddress,event.eventId));
        }
        const results=await this.db.batch(statements);
        for(let index=0;index<chunk.length;index++){
          if((results[index*2]?.meta?.changes??0)>0){inserted++;insertedEvents.push(chunk[index]!);}
          else duplicates++;
        }
      }else{
        for(const event of chunk){
          const result=await this.db.prepare(insertSql).bind(event.eventId,provider,event.signature,event.slot,event.eventIndex,event.classification,JSON.stringify(event),event.walletAddress).run();
          if((result.meta?.changes??0)>0){
            inserted++;insertedEvents.push(event);
          }else{
            duplicates++;
            await this.db.prepare(updateSql).bind(event.walletAddress,event.eventId).run();
          }
        }
      }
    }
    return {inserted,duplicates,insertedEvents};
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
