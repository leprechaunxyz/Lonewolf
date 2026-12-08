import {describe,expect,it,vi} from "vitest";
import {HistoricalQuoteConverter,type HistoricalUsdPriceProvider} from "../src/analytics/historical-quote-converter.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";
function database(cached:Record<string,number>={}){
 const prices=new Map(Object.entries(cached).map(([key,value])=>[key,value]));
 const writes:Array<{mint:string;time:number;price:number}>=[];
 const db={prepare:(sql:string)=>{
  let values:any[]=[];const stmt={
   bind(...args:any[]){values=args;return stmt;},
   async first(){if(!sql.includes("SELECT price_usd"))return null;const key=values[0]+":"+values[1];const value=prices.get(key);return value===undefined?null:{price_usd:value};},
   async run(){if(sql.includes("INSERT INTO historical_token_prices")){const [mint,time,price]=values;prices.set(mint+":"+time,price);writes.push({mint,time,price});}return {meta:{changes:1}};}
  };return stmt;
 }} as unknown as D1QueryBinding;
 return {db,prices,writes};
}
function provider(prices:Record<string,number>){
 const getHistoricalPriceUsd=vi.fn(async(mint:string,requestedAt:number)=>({mint,requestedAt,priceUsd:prices[mint]??0}));
 return {provider:{getHistoricalPriceUsd} as HistoricalUsdPriceProvider,getHistoricalPriceUsd};
}
describe("historical quote converter",()=>{
 it("converts quote amounts using event-time USD prices and stores minute-bucket cache rows",async()=>{
  const memory=database(),{provider:source,getHistoricalPriceUsd}=provider({SOL:100,USDC:1}),converter=new HistoricalQuoteConverter(memory.db,source);
  const time=1_700_000_029;
  const result=await converter.convert(2,"SOL","USDC",time);
  expect(result).toBe(200);
  const bucket=Math.floor(time/60)*60;
  expect(getHistoricalPriceUsd).toHaveBeenCalledWith("SOL",bucket);
  expect(source.getHistoricalPriceUsd).toHaveBeenCalledWith("USDC",bucket);
  expect(memory.writes).toHaveLength(2);
 });
 it("reuses in-memory and durable cached prices within the same minute",async()=>{
  const bucket=Math.floor(1_700_000_029/60)*60,memory=database({["SOL:"+bucket]:100}),{provider:source,getHistoricalPriceUsd}=provider({USDC:1}),converter=new HistoricalQuoteConverter(memory.db,source);
  expect(await converter.convert(1,"SOL","USDC",1_700_000_029)).toBe(100);
  expect(await converter.convert(2,"SOL","USDC",1_700_000_055)).toBe(200);
  expect(getHistoricalPriceUsd).toHaveBeenCalledTimes(1);
  expect(source.getHistoricalPriceUsd).toHaveBeenCalledWith("USDC",bucket);
 });
 it("does not request prices when the source and target quote are identical",async()=>{
  const memory=database(),{provider:source,getHistoricalPriceUsd}=provider({}),converter=new HistoricalQuoteConverter(memory.db,source);
  expect(await converter.convert(-2,"USDC","USDC",1_700_000_000)).toBe(-2);
  expect(getHistoricalPriceUsd).not.toHaveBeenCalled();
 });
 it("fails closed for missing or invalid historical quote prices",async()=>{
  const memory=database(),{provider:source}=provider({SOL:100}),converter=new HistoricalQuoteConverter(memory.db,source);
  await expect(converter.convert(1,"SOL","USDC",1_700_000_000)).rejects.toThrow("invalid data");
  await expect(converter.convert(1,"SOL","USDC",0)).rejects.toThrow("positive Unix");
 });
});
