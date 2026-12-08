import {describe,expect,it,vi} from "vitest";
import {restorePaperRuntime} from "../src/paper/paper-runtime.js";
import {PaperExecutor} from "../src/paper/paper-executor.js";
import type {PaperD1Database} from "../src/storage/d1-paper-store.js";
import type {PaperOrderRequest} from "../src/paper/paper-executor.js";

const request:PaperOrderRequest={idempotencyKey:"paper-1",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",tokenQuantity:2,referencePriceQuote:3,quoteTimestamp:100,now:110,maxQuoteAgeMs:1000,simulatedSlippageBps:20,feeQuote:0.1};
describe("persistent paper runtime",()=>{
 it("replays immutable fills to restore cash and positions after restart",async()=>{
  const fill={idempotency_key:"paper-1",token_quantity:2,execution_price_quote:3*1.002,notional_quote:2*3*1.002,fee_quote:0.1,realized_pnl_quote:0,filled_at:110};
  const select={bind:vi.fn().mockReturnThis(),all:vi.fn().mockResolvedValue({results:[{request_json:JSON.stringify(request),...fill}]}),run:vi.fn().mockResolvedValue({meta:{changes:2}}),first:vi.fn()};
  const db={prepare:vi.fn().mockReturnValue(select)} as unknown as PaperD1Database;
  const runtime=await restorePaperRuntime(db,{USDC:100});
  const snapshot=runtime.executor.snapshot();
  expect(runtime.restoredFills).toBe(1);
  expect(runtime.cancelledOrphanedOrders).toBe(2);
  expect(snapshot.cashByMint.USDC).toBeCloseTo(93.888);
  expect(snapshot.positions[0]?.quantity).toBe(2);
  expect(snapshot.positions[0]?.costBasisQuote).toBeCloseTo(6.112);
 });
});
