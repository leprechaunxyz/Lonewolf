import {describe,expect,it,vi} from "vitest";
import {PaperExecutor,type PaperOrderRequest} from "../src/paper/paper-executor.js";
import {buildPaperRiskSnapshot} from "../src/paper/risk-snapshot-service.js";
import type {PaperRuntime} from "../src/paper/paper-runtime.js";
import type {D1PaperStore,PaperReplayRecord} from "../src/storage/d1-paper-store.js";
import type {PaperD1Database} from "../src/storage/d1-paper-store.js";
import type {JupiterPaperQuoteProvider} from "../src/paper/jupiter-quote-provider.js";
const request:PaperOrderRequest={idempotencyKey:"fill-1",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",tokenQuantity:2,referencePriceQuote:2,quoteTimestamp:1000,now:1010,maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeQuote:0.1};
function makeRuntime(records:PaperReplayRecord[]){
 const executor=new PaperExecutor({USDC:100});executor.execute(request,"trader-1");
 const store={listFilledOrderRequests:vi.fn().mockResolvedValue(records)} as unknown as D1PaperStore;
 return {executor,store,initialCash:{USDC:100},restoredFills:1,cancelledOrphanedOrders:0,poisoned:false} as PaperRuntime;
}
const fillRecord:PaperReplayRecord={traderAddress:"trader-1",request,fill:{idempotency_key:"fill-1",token_quantity:2,execution_price_quote:2,notional_quote:4,fee_quote:0.1,realized_pnl_quote:0,filled_at:1010}};
function database(state:any){
 const db={prepare:(sql:string)=>{
  const stmt:any={bind:vi.fn().mockReturnThis(),first:vi.fn().mockResolvedValue(state),all:vi.fn().mockResolvedValue({results:[]}),run:vi.fn().mockResolvedValue({meta:{changes:1}})};
  return stmt;
 }} as unknown as PaperD1Database;
 return db;
}
function provider(price=3,age=10){
 return {getReferencePrice:vi.fn().mockResolvedValue({side:"sell",tokenMint:"TOKEN",quoteMint:"USDC",referencePriceQuotePerToken:price,quoteTimestamp:1000,receivedAt:1000+age,priceImpactFraction:0.01,provider:"jupiter"})} as unknown as JupiterPaperQuoteProvider;
}
describe("paper risk snapshot service",()=>{
 it("marks open positions and calculates portfolio, token, trader and position exposure",async()=>{
  const today=new Date(1010).toISOString().slice(0,10),rt=makeRuntime([fillRecord]),quotes=provider();
  const result=await buildPaperRiskSnapshot(rt,database({daily_date:today,daily_start_equity_quote:100,peak_equity_quote:102}),quotes,{traderAddress:"trader-1",tokenMint:"TOKEN",quoteMint:"USDC",maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeBps:0,fixedFeeQuote:0,maxPriceImpactFraction:0.05},1010);
  expect(result.snapshot.cashQuote).toBeCloseTo(95.9);expect(result.snapshot.equityQuote).toBeCloseTo(101.9);expect(result.snapshot.dailyNetPnlQuote).toBeCloseTo(1.9);expect(result.snapshot.peakEquityQuote).toBe(102);expect(result.snapshot.totalOpenExposureQuote).toBe(6);expect(result.snapshot.tokenOpenExposureQuote).toBe(6);expect(result.snapshot.traderOpenExposureQuote).toBe(6);expect(result.snapshot.positionOpenExposureQuote).toBe(6);
  expect(result.markPrices.TOKEN).toBe(3);
  expect(quotes.getReferencePrice).toHaveBeenCalledWith({side:"sell",tokenMint:"TOKEN",quoteMint:"USDC",amount:2});
 });
 it("resets daily starting equity on a new UTC day but retains lifetime peak",async()=>{
  const rt=makeRuntime([fillRecord]),quotes=provider();
  const result=await buildPaperRiskSnapshot(rt,database({daily_date:"1969-12-31",daily_start_equity_quote:80,peak_equity_quote:120}),quotes,{traderAddress:"trader-1",tokenMint:"TOKEN",quoteMint:"USDC",maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeBps:0,fixedFeeQuote:0,maxPriceImpactFraction:0.05},1010);
  expect(result.snapshot.dailyNetPnlQuote).toBeCloseTo(0);
  expect(result.snapshot.peakEquityQuote).toBe(120);
 });
 it("fails closed on stale marks or a mismatch between durable and in-memory fills",async()=>{
  const rt=makeRuntime([fillRecord]),stale=provider(3,2000);
  await expect(buildPaperRiskSnapshot(rt,database(null),stale,{traderAddress:"trader-1",tokenMint:"TOKEN",quoteMint:"USDC",maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeBps:0,fixedFeeQuote:0,maxPriceImpactFraction:0.05},3000)).rejects.toThrow("stale");
  const mismatch=makeRuntime([]);
  await expect(buildPaperRiskSnapshot(mismatch,database(null),provider(),{traderAddress:"trader-1",tokenMint:"TOKEN",quoteMint:"USDC",maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeBps:0,fixedFeeQuote:0,maxPriceImpactFraction:0.05},1010)).rejects.toThrow("fill count");
 });

 it("fails closed when trader-attributed cost basis differs from durable fills",async()=>{
  const mismatched:PaperReplayRecord={...fillRecord,fill:{...fillRecord.fill,fee_quote:0.2}};
  const rt=makeRuntime([mismatched]);
  await expect(buildPaperRiskSnapshot(rt,database(null),provider(),{traderAddress:"trader-1",tokenMint:"TOKEN",quoteMint:"USDC",maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeBps:0,fixedFeeQuote:0,maxPriceImpactFraction:0.05},1010)).rejects.toThrow("deterministic request replay");
 });

 it("detects altered fill notional and fee values even when their sum preserves cost basis",async()=>{
  const tampered:PaperReplayRecord={...fillRecord,fill:{...fillRecord.fill,notional_quote:3.9,fee_quote:0.2}};
  const rt=makeRuntime([tampered]);
  await expect(buildPaperRiskSnapshot(rt,database(null),provider(),{traderAddress:"trader-1",tokenMint:"TOKEN",quoteMint:"USDC",maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeBps:0,fixedFeeQuote:0,maxPriceImpactFraction:0.05},1010)).rejects.toThrow("deterministic request replay");
 });
 it("marks equity at net liquidation value after configured slippage and fees",async()=>{
  const rt=makeRuntime([fillRecord]);
  const today=new Date(1010).toISOString().slice(0,10);
  const result=await buildPaperRiskSnapshot(rt,database({daily_date:today,daily_start_equity_quote:100,peak_equity_quote:102}),provider(3),{
   traderAddress:"trader-1",tokenMint:"TOKEN",quoteMint:"USDC",maxQuoteAgeMs:1000,
   simulatedSlippageBps:100,feeBps:100,fixedFeeQuote:0.1,maxPriceImpactFraction:0.05
  },1010);
  expect(result.snapshot.totalOpenExposureQuote).toBe(6);
  expect(result.snapshot.equityQuote).toBeCloseTo(101.6806);
  expect(result.snapshot.dailyNetPnlQuote).toBeCloseTo(1.6806);
 });
});
