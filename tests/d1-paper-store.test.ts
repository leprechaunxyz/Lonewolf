import { describe, expect, it, vi } from "vitest";
import { D1PaperStore, type PaperD1Database } from "../src/storage/d1-paper-store.js";
import type { PaperFill, PaperOrderRequest } from "../src/paper/paper-executor.js";

const request: PaperOrderRequest = {
  idempotencyKey:"order-1",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",
  tokenQuantity:2,referencePriceQuote:3,quoteTimestamp:100,now:110,
  maxQuoteAgeMs:1000,simulatedSlippageBps:20,feeQuote:0.1
};
const fill: PaperFill = {
  idempotencyKey:"order-1",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",
  tokenQuantity:2,executionPriceQuote:3.006,notionalQuote:6.012,
  feeQuote:0.1,realizedPnlQuote:0,filledAt:110,mode:"paper"
};
describe("D1PaperStore",()=>{
  it("creates an idempotent planned order and detects key collisions",async()=>{
    const order={idempotency_key:"order-1",trader_address:"trader",token_mint:"TOKEN",quote_mint:"USDC",side:"buy",requested_quantity:2,status:"planned",rejection_reason:null,request_json:JSON.stringify(request)};
    const statement={bind:vi.fn().mockReturnThis(),run:vi.fn().mockResolvedValue({meta:{changes:1}}),first:vi.fn().mockResolvedValue(order)};
    const db={prepare:vi.fn().mockReturnValue(statement)} as unknown as PaperD1Database;
    const store=new D1PaperStore(db);
    expect((await store.createOrder("order-1","trader",request)).status).toBe("planned");
    await expect(store.createOrder("order-1","different-trader",request)).rejects.toThrow(/different paper order/);
  });
  it("detects duplicate fills and records new fills",async()=>{
    const first={bind:vi.fn().mockReturnThis(),run:vi.fn().mockResolvedValue({meta:{changes:1}}),first:vi.fn().mockResolvedValue(null)};
    const insert={bind:vi.fn().mockReturnThis(),run:vi.fn().mockResolvedValue({meta:{changes:1}}),first:vi.fn()};
    const update={bind:vi.fn().mockReturnThis(),run:vi.fn().mockResolvedValue({meta:{changes:1}}),first:vi.fn()};
    const db={prepare:vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(insert).mockReturnValueOnce(update)} as unknown as PaperD1Database;
    const store=new D1PaperStore(db);
    expect(await store.recordFill(fill)).toBe("inserted");
    expect(db.prepare).toHaveBeenCalledTimes(3);
  });

  it("recovers fill-backed orders even if the process stopped before marking the order filled",async()=>{
    const statements:string[]=[];
    const db={prepare:(sql:string)=>{
      statements.push(sql);
      const statement={bind:vi.fn().mockReturnThis(),run:vi.fn().mockResolvedValue({meta:{changes:2}}),all:vi.fn().mockResolvedValue({results:[]}),first:vi.fn().mockResolvedValue(null)};
      return statement;
    }} as unknown as PaperD1Database;
    const store=new D1PaperStore(db);
    await store.rejectOrphanedPlannedOrders();
    expect(statements[0]).toContain("EXISTS (SELECT 1 FROM paper_fills");
    expect(statements[1]).toContain("NOT EXISTS (SELECT 1 FROM paper_fills");
    const replay=await store.listFilledOrderRequests();
    expect(statements[2]).not.toContain("o.status='filled'");
    expect(replay).toEqual([]);
  });

  it("replays each durable fill with its source trader identity",async()=>{
    const row={trader_address:"trader-1",order_token_mint:"TOKEN",order_quote_mint:"USDC",order_side:"buy",requested_quantity:2,request_json:JSON.stringify(request),idempotency_key:"order-1",token_quantity:2,execution_price_quote:3.006,notional_quote:6.012,fee_quote:0.1,realized_pnl_quote:0,filled_at:110};
    const statement={bind:vi.fn().mockReturnThis(),all:vi.fn().mockResolvedValue({results:[row]}),run:vi.fn(),first:vi.fn()};
    const db={prepare:vi.fn().mockReturnValue(statement)} as unknown as PaperD1Database;
    const records=await new D1PaperStore(db).listFilledOrderRequests();
    expect(records[0]?.traderAddress).toBe("trader-1");
    expect(records[0]?.request.idempotencyKey).toBe("order-1");
    expect(db.prepare).toHaveBeenCalledWith(expect.stringContaining("o.trader_address"));
  });

  it("rejects replay rows whose immutable order columns disagree with request JSON",async()=>{
    const row={trader_address:"trader-1",order_token_mint:"OTHER",order_quote_mint:"USDC",order_side:"buy",requested_quantity:2,request_json:JSON.stringify(request),idempotency_key:"order-1",token_quantity:2,execution_price_quote:3.006,notional_quote:6.012,fee_quote:0.1,realized_pnl_quote:0,filled_at:110};
    const statement={bind:vi.fn().mockReturnThis(),all:vi.fn().mockResolvedValue({results:[row]}),run:vi.fn(),first:vi.fn()};
    const db={prepare:vi.fn().mockReturnValue(statement)} as unknown as PaperD1Database;
    await expect(new D1PaperStore(db).listFilledOrderRequests()).rejects.toThrow("does not reconcile");
  });
});
