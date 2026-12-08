import {describe,expect,it,vi} from "vitest";
import {normalizeQuoteHistory,type QuoteCompletedTrade,type QuoteRealizedEvent} from "../src/analytics/base-quote-performance.js";
import type {HistoricalQuoteConverter} from "../src/analytics/historical-quote-converter.js";
const completed=(quoteMint:string,tradeId:string,pnl:number):QuoteCompletedTrade=>({
 tokenMint:"TOKEN",tradeId,traderAddress:"wallet",closedAt:1_700_000_000_000,
 netPnlQuote:pnl,grossPnlQuote:pnl+1,feesQuote:1,entryNotionalQuote:100
});
const realized=(quoteMint:string,eventId:string,pnl:number):QuoteRealizedEvent=>({
 tokenMint:"TOKEN",eventId,closedAt:1_700_000_000_000,netPnlQuote:pnl
});
describe("base quote history normalization",()=>{
 it("keeps base-quote history and converts other quote assets at each close time",async()=>{
  const converter={convert:vi.fn(async(amount:number)=>amount*2)} as unknown as HistoricalQuoteConverter;
  const result=await normalizeQuoteHistory(
   new Map([["USDC",[completed("USDC","base",10)]],["SOL",[completed("SOL","sol",5)]]]),
   new Map([["USDC",[realized("USDC","base-exit",10)]],["SOL",[realized("SOL","sol-exit",5)]]]),
   "USDC",converter
  );
  expect(result.valuationComplete).toBe(true);
  expect(result.unpricedQuoteMints).toEqual([]);
  expect(result.completedTrades.map(t=>t.netPnlQuote)).toEqual([10,10]);
  expect(result.realizedEvents.map(e=>e.netPnlQuote)).toEqual([10,10]);
  expect(converter.convert).toHaveBeenCalledTimes(5);
 });
 it("marks non-base quote history unpriced when historical conversion is unavailable",async()=>{
  const result=await normalizeQuoteHistory(
   new Map([["USDC",[completed("USDC","base",10)]],["SOL",[completed("SOL","sol",5)]]]),
   new Map([["SOL",[realized("SOL","sol-exit",5)]]]),
   "USDC"
  );
  expect(result.valuationComplete).toBe(false);
  expect(result.unpricedQuoteMints).toEqual(["SOL"]);
  expect(result.completedTrades.map(t=>t.tradeId)).toEqual(["USDC:base"]);
 });
 it("rejects an empty base quote instead of inventing a conversion target",async()=>{
  await expect(normalizeQuoteHistory(new Map(),new Map(),"")).rejects.toThrow("Base quote mint");
 });
});
