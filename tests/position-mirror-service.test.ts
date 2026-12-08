import {describe,expect,it,vi} from "vitest";
import {getPaperTraderPosition,getSourcePositionBeforeEvent} from "../src/paper/position-mirror-service.js";
import type {PaperD1Database,D1PaperStore,PaperReplayRecord} from "../src/storage/d1-paper-store.js";
import type {PaperRuntime} from "../src/paper/paper-runtime.js";
function db(rows:any[]){
 const instance={prepare:vi.fn(()=>({bind:vi.fn().mockReturnThis(),all:vi.fn().mockResolvedValue({results:rows})}))} as unknown as PaperD1Database;
 return instance;
}
describe("position mirror reconstruction",()=>{
 it("reconstructs source position before an event in slot and transaction order",async()=>{
  const source=db([{side:"buy",quantity:10},{side:"sell",quantity:2},{side:"buy",quantity:1}]);
  const quantity=await getSourcePositionBeforeEvent(source,"trader","TOKEN","USDC",100,3);
  expect(quantity).toBe(9);
 });
 it("isolates quote assets and rejects invalid source ledger oversells",async()=>{
  const source=db([{side:"buy",quantity:2},{side:"sell",quantity:3}]);
  await expect(getSourcePositionBeforeEvent(source,"trader","TOKEN","USDC",100,3)).rejects.toThrow("oversell");
 });
 it("calculates copied position only from fills attributed to the source trader",async()=>{
  const records:PaperReplayRecord[]=[
   {traderAddress:"trader-1",request:{idempotencyKey:"a",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",tokenQuantity:5,referencePriceQuote:1,quoteTimestamp:1,now:2,maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeQuote:0},fill:{idempotency_key:"a",token_quantity:5,execution_price_quote:1,notional_quote:5,fee_quote:0,realized_pnl_quote:0,filled_at:2}},
   {traderAddress:"trader-1",request:{idempotencyKey:"b",side:"sell",tokenMint:"TOKEN",quoteMint:"USDC",tokenQuantity:2,referencePriceQuote:1,quoteTimestamp:2,now:3,maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeQuote:0},fill:{idempotency_key:"b",token_quantity:2,execution_price_quote:1,notional_quote:2,fee_quote:0,realized_pnl_quote:0,filled_at:3}},
   {traderAddress:"trader-2",request:{idempotencyKey:"c",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",tokenQuantity:20,referencePriceQuote:1,quoteTimestamp:1,now:2,maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeQuote:0},fill:{idempotency_key:"c",token_quantity:20,execution_price_quote:1,notional_quote:20,fee_quote:0,realized_pnl_quote:0,filled_at:2}}
  ];
  const runtime={store:{listFilledOrderRequests:vi.fn().mockResolvedValue(records)},poisoned:false} as unknown as PaperRuntime;
  await expect(getPaperTraderPosition(runtime,"trader-1","TOKEN","USDC")).resolves.toBe(3);
  await expect(getPaperTraderPosition(runtime,"trader-2","TOKEN","USDC")).resolves.toBe(20);
 });
});
