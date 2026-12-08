import {describe,expect,it,vi} from "vitest";
import {restorePaperRuntime,executePersistentPaperOrder,type PaperRuntime} from "../src/paper/paper-runtime.js";
import {PaperExecutor} from "../src/paper/paper-executor.js";
import {D1PaperStore,type PaperD1Database} from "../src/storage/d1-paper-store.js";
import type {PaperOrderRequest} from "../src/paper/paper-executor.js";

const request:PaperOrderRequest={idempotencyKey:"paper-1",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",tokenQuantity:2,referencePriceQuote:3,quoteTimestamp:100,now:110,maxQuoteAgeMs:1000,simulatedSlippageBps:20,feeQuote:0.1};
describe("persistent paper runtime",()=>{
 it("replays immutable fills to restore cash and positions after restart",async()=>{
  const fill={idempotency_key:"paper-1",token_quantity:2,execution_price_quote:3*1.002,notional_quote:2*3*1.002,fee_quote:0.1,realized_pnl_quote:0,filled_at:110};
  const select={bind:vi.fn().mockReturnThis(),all:vi.fn().mockResolvedValue({results:[{trader_address:"default",order_token_mint:"TOKEN",order_quote_mint:"USDC",order_side:"buy",requested_quantity:2,request_json:JSON.stringify(request),...fill}]}),run:vi.fn().mockResolvedValue({meta:{changes:2}}),first:vi.fn()};
  const db={prepare:vi.fn().mockReturnValue(select)} as unknown as PaperD1Database;
  const runtime=await restorePaperRuntime(db,{USDC:100});
  const snapshot=runtime.executor.snapshot();
  expect(runtime.restoredFills).toBe(1);
  expect(runtime.cancelledOrphanedOrders).toBe(2);
  expect(snapshot.cashByMint.USDC).toBeCloseTo(93.888);
  expect(snapshot.positions[0]?.quantity).toBe(2);
  expect(snapshot.positions[0]?.costBasisQuote).toBeCloseTo(6.112);
 });

 it("restores the in-memory simulator if durable fill persistence fails",async()=>{
  const store={
   createOrder:vi.fn().mockResolvedValue({status:"planned"}),
   recordFill:vi.fn().mockRejectedValue(new Error("D1 write failed")),
   listFilledOrderRequests:vi.fn().mockResolvedValue([]),
   rejectOrphanedPlannedOrders:vi.fn().mockResolvedValue(1),
   rejectOrder:vi.fn()
  } as unknown as D1PaperStore;
  const runtime:PaperRuntime={executor:new PaperExecutor({USDC:100}),store,initialCash:{USDC:100},restoredFills:0,cancelledOrphanedOrders:0,poisoned:false};
  await expect(executePersistentPaperOrder(runtime,"trader",request)).rejects.toThrow("D1 write failed");
  expect(runtime.executor.snapshot().cashByMint.USDC).toBe(100);
  expect(runtime.executor.snapshot().fills).toHaveLength(0);
  expect(runtime.poisoned).toBe(false);
  expect(store.rejectOrphanedPlannedOrders).toHaveBeenCalledOnce();
 });
 it("poisons the runtime if durable ledger replay also fails",async()=>{
  const store={
   createOrder:vi.fn().mockResolvedValue({status:"planned"}),
   recordFill:vi.fn().mockRejectedValue(new Error("D1 write failed")),
   listFilledOrderRequests:vi.fn().mockRejectedValue(new Error("D1 unavailable")),
   rejectOrphanedPlannedOrders:vi.fn(),
   rejectOrder:vi.fn()
  } as unknown as D1PaperStore;
  const runtime:PaperRuntime={executor:new PaperExecutor({USDC:100}),store,initialCash:{USDC:100},restoredFills:0,cancelledOrphanedOrders:0,poisoned:false};
  await expect(executePersistentPaperOrder(runtime,"trader",request)).rejects.toThrow("runtime halted");
  expect(runtime.poisoned).toBe(true);
  await expect(executePersistentPaperOrder(runtime,"trader",{...request,idempotencyKey:"paper-2"})).rejects.toThrow("halted");
 });

 it("poisons the runtime if a stop-blocked planned order cannot be durably rejected",async()=>{
  const store={
   createOrder:vi.fn().mockResolvedValue({status:"planned"}),
   recordFill:vi.fn(),
   listFilledOrderRequests:vi.fn().mockResolvedValue([]),
   rejectOrphanedPlannedOrders:vi.fn(),
   rejectOrder:vi.fn().mockRejectedValue(new Error("D1 rejection write failed"))
  } as unknown as D1PaperStore;
  const runtime:PaperRuntime={executor:new PaperExecutor({USDC:100}),store,initialCash:{USDC:100},restoredFills:0,cancelledOrphanedOrders:0,poisoned:false};
  await expect(executePersistentPaperOrder(runtime,"trader",request,async()=>true)).rejects.toThrow("stop-blocked planned order could not be rejected");
  expect(runtime.poisoned).toBe(true);
  expect(runtime.executor.snapshot().fills).toHaveLength(0);
  await expect(executePersistentPaperOrder(runtime,"trader",{...request,idempotencyKey:"paper-after-stop"})).rejects.toThrow("halted");
 });
 it("replays a fill already persisted by another runtime before returning an idempotent result",async()=>{
  const expected=new PaperExecutor({USDC:100}).execute(request);
  const record={traderAddress:"trader",request,fill:{idempotency_key:expected.idempotencyKey,token_quantity:expected.tokenQuantity,execution_price_quote:expected.executionPriceQuote,notional_quote:expected.notionalQuote,fee_quote:expected.feeQuote,realized_pnl_quote:expected.realizedPnlQuote,filled_at:expected.filledAt}};
  const store={
   createOrder:vi.fn().mockResolvedValue({status:"filled"}),
   listFilledOrderRequests:vi.fn().mockResolvedValue([record]),
   rejectOrphanedPlannedOrders:vi.fn().mockResolvedValue(0),
   recordFill:vi.fn(),
   rejectOrder:vi.fn()
  } as unknown as D1PaperStore;
  const runtime:PaperRuntime={executor:new PaperExecutor({USDC:100}),store,initialCash:{USDC:100},restoredFills:0,cancelledOrphanedOrders:0,poisoned:false};
  const fill=await executePersistentPaperOrder(runtime,"trader",request);
  expect(fill.idempotencyKey).toBe(request.idempotencyKey);
  expect(runtime.executor.snapshot().fills).toHaveLength(1);
  expect(runtime.executor.snapshot().cashByMint.USDC).toBeCloseTo(93.888);
  expect(store.listFilledOrderRequests).toHaveBeenCalledOnce();
 });
});
