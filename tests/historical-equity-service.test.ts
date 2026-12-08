import {describe,expect,it,vi} from "vitest";
import {snapshotHistoricalPortfolioEquity} from "../src/worker/historical-equity-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

function makeDb(cached:any=null){
 let inserted=false;
 const stored=cached??{total_value_usd:100,quote_price_usd:2,equity_quote:50,asset_count:1};
 const db={prepare:(sql:string)=>{
  const statement:any={
   bind:vi.fn().mockReturnThis(),
   first:vi.fn().mockImplementation(async()=>inserted?stored:cached),
   run:vi.fn().mockImplementation(async()=>{inserted=true;return {meta:{changes:1}}}),
   all:vi.fn()
  };
  return statement;
 }} as unknown as D1QueryBinding;
 return {db,wasInserted:()=>inserted};
}
describe("historical portfolio equity service",()=>{
 it("fetches hourly USD net worth and quote price, then stores the conversion",async()=>{
  const fetchMock=vi.fn()
   .mockResolvedValueOnce({ok:true,status:200,json:async()=>({success:true,data:{items:[{value:100}],total:1}})} as Response)
   .mockResolvedValueOnce({ok:true,status:200,json:async()=>({success:true,data:{value:2}})} as Response);
  vi.stubGlobal("fetch",fetchMock);
  try{
   const {db,wasInserted}=makeDb();
   const now=Math.floor(Date.now()/1000),unixTime=now-1200;
   const result=await snapshotHistoricalPortfolioEquity(db,"wallet","USDC","birdeye-key",unixTime,now);
   expect(result.equityQuote).toBe(50);
   expect(result.totalValueUsd).toBe(100);
   expect(result.resolution).toBe("1h");
   expect(wasInserted()).toBe(true);
   expect(fetchMock).toHaveBeenCalledTimes(2);
  }finally{vi.unstubAllGlobals();}
 });
 it("reuses an existing hourly checkpoint without provider credentials or network calls",async()=>{
  const fetchMock=vi.fn();
  vi.stubGlobal("fetch",fetchMock);
  try{
   const {db}=makeDb({total_value_usd:120,quote_price_usd:2,equity_quote:60,asset_count:2});
   const now=Math.floor(Date.now()/1000),unixTime=now-1200;
   const result=await snapshotHistoricalPortfolioEquity(db,"wallet","USDC","",unixTime,now);
   expect(result.equityQuote).toBe(60);
   expect(result.assetCount).toBe(2);
   expect(fetchMock).not.toHaveBeenCalled();
  }finally{vi.unstubAllGlobals();}
 });
 it("rejects corrupt cached checkpoints",async()=>{
  const {db}=makeDb({total_value_usd:100,quote_price_usd:0,equity_quote:0,asset_count:1});
  const now=Math.floor(Date.now()/1000);
  await expect(snapshotHistoricalPortfolioEquity(db,"wallet","USDC","",now-1200,now)).rejects.toThrow("corrupt");
 });
});
