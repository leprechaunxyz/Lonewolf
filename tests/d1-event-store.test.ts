import { describe, expect, it, vi } from "vitest";
import { D1EventStore, type D1Binding } from "../src/storage/d1-event-store.js";
import type { WalletActivityEvent } from "../src/ingestion/events.js";

function event(): WalletActivityEvent {
  return {
    eventId:"sig:0",signature:"sig",slot:10,eventIndex:0,blockTime:1_700_000_000,
    walletAddress:"wallet",classification:"swap_trade",tokenMint:"TOKEN",side:"buy",
    tokenAmount:2,quoteMint:"USDC",quoteAmount:5,feeQuoteAmount:0,sourceTraderAddress:"wallet"
  };
}
describe("D1EventStore",()=>{
  it("reports inserted and duplicate events from D1 change counts",async()=>{
    const run=vi.fn().mockResolvedValueOnce({meta:{changes:1}}).mockResolvedValueOnce({meta:{changes:0}}).mockResolvedValueOnce({meta:{changes:1}});
    const statement={bind:vi.fn().mockReturnThis(),run};
    const db={prepare:vi.fn().mockReturnValue(statement)} as unknown as D1Binding;
    const store=new D1EventStore(db);
    expect(await store.saveEvent("helius",event())).toBe("inserted");
    expect(await store.saveEvent("helius",event())).toBe("duplicate");
    expect(db.prepare).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO ingestion_events"));
  });
  it("batches event inserts and legacy wallet-address repairs",async()=>{
    const run=vi.fn();
    const statement={bind:vi.fn().mockReturnThis(),run};
    const batch=vi.fn().mockResolvedValue([{meta:{changes:1}},{meta:{changes:0}},{meta:{changes:0}},{meta:{changes:1}}]);
    const db={prepare:vi.fn().mockReturnValue(statement),batch} as unknown as D1Binding;
    const store=new D1EventStore(db);
    const result=await store.saveEvents("helius",[event(),{...event(),eventId:"sig:1",eventIndex:1}]);
    expect(result.inserted).toBe(1);
    expect(result.duplicates).toBe(1);
    expect(result.insertedEvents).toHaveLength(1);
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0]?.[0]).toHaveLength(4);
  });

  it("upgrades previously unknown or transfer rows when a replay identifies a swap",async()=>{
    const prepared:string[]=[];
    const statement={bind:vi.fn().mockReturnThis(),run:vi.fn()};
    const batch=vi.fn().mockResolvedValue([{meta:{changes:1}},{meta:{changes:0}}]);
    const db={prepare:vi.fn((sql:string)=>{prepared.push(sql);return statement;}),batch} as unknown as D1Binding;
    const store=new D1EventStore(db);
    const swap={...event(),classification:"swap_trade" as const};
    const result=await store.saveEvents("helius",[swap]);
    expect(result.inserted).toBe(1);
    expect(result.insertedEvents[0]?.classification).toBe("swap_trade");
    expect(prepared[0]).toContain("ON CONFLICT(event_id) DO UPDATE");
    expect(prepared[0]).toContain("excluded.classification='swap_trade'");
    expect(prepared[0]).toContain("processed=0");
  });

  it("persists resumable backfill checkpoint data",async()=>{
    const run=vi.fn().mockResolvedValue({meta:{changes:1}});
    const statement={bind:vi.fn().mockReturnThis(),run};
    const db={prepare:vi.fn().mockReturnValue(statement)} as unknown as D1Binding;
    const store=new D1EventStore(db);
    await store.saveCheckpoint("wallet","helius",100,200,{
      paginationToken:"cursor",pagesCompleted:2,transactionsSeen:200,tradesAccepted:5,ignored:195,complete:false
    });
    expect(statement.bind).toHaveBeenCalledWith("wallet","helius",100,200,"cursor",0);
  });
});
